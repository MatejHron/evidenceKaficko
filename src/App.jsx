import React, { useState, useEffect, useCallback } from "react";
import "./App.css";

const API_URL = "https://crm.skch.cz/ajax0/procedure.php";
const AUTH_HEADER = "Basic " + btoa("coffe:kafe");

export default function App() {
  const [users, setUsers] = useState([]);
  const [drinkTypes, setDrinkTypes] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState(localStorage.getItem("lastUser") || "");
  const [monthlySummary, setMonthlySummary] = useState([]);
  const [dailyStats, setDailyStats] = useState({});
  const [drinkCounts, setDrinkCounts] = useState({});
  const [viewPeriod, setViewPeriod] = useState("day"); 
  const [isLoading, setIsLoading] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [notification, setNotification] = useState({ message: "", type: "" });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const showNotification = (message, type) => {
    setNotification({ message, type });
    setTimeout(() => setNotification({ message: "", type: "" }), 4000);
  };

  const getLocalDailyStats = useCallback((userId) => {
    if (!userId) return {};
    const savedData = JSON.parse(localStorage.getItem(`coffee_stats_user_${userId}`) || "{}");
    const todayDate = new Date().toLocaleDateString();
    return savedData.date === todayDate ? savedData.data : {};
  }, []);

  const resetDrinkCounts = useCallback(() => {
    const reset = {}; 
    drinkTypes.forEach(t => reset[t.typ] = 0); 
    setDrinkCounts(reset);
  }, [drinkTypes]);

  const loadUserStats = useCallback(async () => {
    if (!selectedUserId) { setDailyStats({}); setMonthlySummary([]); return; }
    setDailyStats(getLocalDailyStats(selectedUserId));
    setIsLoading(true);
    const now = new Date();
    const url = `${API_URL}?cmd=getSummaryOfDrinks&userId=${selectedUserId}&month=${now.getMonth() + 1}&year=${now.getFullYear()}&_t=${Date.now()}`;
    try {
      const response = await fetch(url, { headers: { Authorization: AUTH_HEADER } });
      if (response.ok) setMonthlySummary(Object.values(await response.json()));
    } catch { console.error("Stats fail"); } finally { setIsLoading(false); }
  }, [selectedUserId, getLocalDailyStats]);

  const resendOfflineData = useCallback(async () => {
    const data = JSON.parse(localStorage.getItem("offlineDrinks") || "[]");
    if (data.length === 0) return;

    const remaining = [];
    for (const payload of data) {
      try {
        const res = await fetch(`${API_URL}?cmd=saveDrinks`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: AUTH_HEADER },
          body: JSON.stringify(payload)
        });
        if (!res.ok) remaining.push(payload);
      } catch {
        remaining.push(payload);
      }
    }
    localStorage.setItem("offlineDrinks", JSON.stringify(remaining));
    if (remaining.length === 0) {
      showNotification("Offline data odeslána", "success");
      loadUserStats();
    }
  }, [loadUserStats]);

  useEffect(() => {
    const handleStatus = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', handleStatus);
    window.addEventListener('offline', handleStatus);
    window.addEventListener('online', resendOfflineData);
    return () => {
      window.removeEventListener('online', handleStatus);
      window.removeEventListener('offline', handleStatus);
      window.removeEventListener('online', resendOfflineData);
    };
  }, [resendOfflineData]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [usersRes, typesRes] = await Promise.all([
          fetch(`${API_URL}?cmd=getPeopleList`, { headers: { Authorization: AUTH_HEADER } }),
          fetch(`${API_URL}?cmd=getTypesList`, { headers: { Authorization: AUTH_HEADER } })
        ]);
        const userData = Object.values(await usersRes.json());
        const typeData = Object.values(await typesRes.json());
        setUsers(userData);
        setDrinkTypes(typeData);
        const initialCounts = {}; 
        typeData.forEach(t => initialCounts[t.typ] = 0); 
        setDrinkCounts(initialCounts);
        resendOfflineData();
      } catch (error) { 
        showNotification("Chyba načítání dat", "error");
      }
    };
    fetchData();
  }, [resendOfflineData]);

  useEffect(() => {
    if (!selectedUserId) return;
    const lastCheckDate = localStorage.getItem(`last_day_check_${selectedUserId}`);
    const todayDate = new Date().toLocaleDateString();

    if (lastCheckDate && lastCheckDate !== todayDate) {
      const yesterdayData = JSON.parse(localStorage.getItem(`coffee_stats_user_${selectedUserId}`) || "{}");
      if (yesterdayData.data && Object.keys(yesterdayData.data).length > 0) {
        const summaryText = Object.entries(yesterdayData.data).map(([n, c]) => `${n}: ${c}ks`).join(", ");
        alert(`Včerejší bilance: ${summaryText}`);
        localStorage.removeItem(`coffee_stats_user_${selectedUserId}`);
        setDailyStats({});
      }
    }
    localStorage.setItem(`last_day_check_${selectedUserId}`, todayDate);
  }, [selectedUserId]);

  useEffect(() => { loadUserStats(); }, [loadUserStats]);

  const handleSendDrinks = async (e) => {
    e.preventDefault();
    if (!selectedUserId) return showNotification("Vyberte osobu", "error");
    
    const drinksPayload = Object.entries(drinkCounts)
      .filter(([_, v]) => v > 0)
      .map(([type, value]) => ({ type, value }));
      
    if (drinksPayload.length === 0) return showNotification("Vyberte nápoj", "error");

    setIsSubmitting(true);

    const updateLocalState = () => {
      const todayDate = new Date().toLocaleDateString();
      const currentLocalStats = getLocalDailyStats(selectedUserId);
      drinksPayload.forEach(item => { currentLocalStats[item.type] = (currentLocalStats[item.type] || 0) + item.value; });
      localStorage.setItem(`coffee_stats_user_${selectedUserId}`, JSON.stringify({ date: todayDate, data: currentLocalStats }));
      setDailyStats({...currentLocalStats});
      resetDrinkCounts();
    };

    const payload = { user: selectedUserId, drinks: drinksPayload };

    try {
      const response = await fetch(`${API_URL}?cmd=saveDrinks`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: AUTH_HEADER },
        body: JSON.stringify(payload)
      });
      if (response.ok) {
        updateLocalState();
        showNotification("Uloženo!", "success");
        loadUserStats();
      } else { throw new Error(); }
    } catch (error) {
      updateLocalState();
      const existing = JSON.parse(localStorage.getItem("offlineDrinks") || "[]");
      existing.push(payload);
      localStorage.setItem("offlineDrinks", JSON.stringify(existing));
      showNotification("Uloženo offline", "offline");
    } finally {
      setIsSubmitting(false);
    }
  };

  // --- ZDE ZAČÍNÁ HTML (JSX) ---
  return (
    <div className="container">
      <div className={`notify ${notification.type} ${notification.message ? "show" : ""}`}>
        {notification.message}
      </div>

      <div className="card">
        <div className="header">
          <h1>Evidence nápojů</h1>
    <span className={`status ${isOnline ? "online" : "offline"}`}></span>
        </div>

        <form onSubmit={handleSendDrinks}>
          <div className="form-group">
            <label>Kdo si dává nápoj?</label>
            <select 
              value={selectedUserId} 
              onChange={(e) => {
                setSelectedUserId(e.target.value);
                localStorage.setItem("lastUser", e.target.value);
              }} 
              required
            >
              {!selectedUserId && <option value="" disabled>Vyberte osobu...</option>}
              {users.map(u => <option key={u.ID} value={u.ID}>{u.name}</option>)}
            </select>
          </div>

          <div className="drinks">
            {drinkTypes.map(drink => (
              <div key={drink.typ} className="drink-row">
                <span className="drink-name">{drink.typ}:</span>
                <div className="controls">
                  <button type="button" className="btn-minus" onClick={() => setDrinkCounts({...drinkCounts, [drink.typ]: Math.max(0, (drinkCounts[drink.typ] || 0) - 1)})}>-</button>
                  <input type="number" value={drinkCounts[drink.typ] || 0} readOnly />
                  <button type="button" className="btn-plus" onClick={() => setDrinkCounts({...drinkCounts, [drink.typ]: (drinkCounts[drink.typ] || 0) + 1})}>+</button>
                </div>
              </div>
            ))}
          </div>

          <button type="submit" className="btn-submit" disabled={isSubmitting}>
            {isSubmitting ? "Odesílám..." : "Odeslat"}
          </button>
        </form>

        <div className="tabs">
          <button type="button" className={viewPeriod === "day" ? "active" : ""} onClick={() => setViewPeriod("day")}>Dnes</button>
          <button type="button" className={viewPeriod === "month" ? "active" : ""} onClick={() => setViewPeriod("month")}>Měsíc</button>
        </div>
        
        <div className="stats">
          {isLoading ? (
            <div className="loading">Načítám...</div>
          ) : (viewPeriod === "day" ? Object.entries(dailyStats) : monthlySummary).length === 0 ? (
            <div className="loading">
              {viewPeriod === "day" ? "Dnes zatím žádné nápoje " : "Tento měsíc zatím žádné nápoje "}
            </div>
          ) : (
            (viewPeriod === "day" ? Object.entries(dailyStats) : monthlySummary).map((item, idx) => (
              <div key={idx} className="stat-row">
                <span>{item[0]}</span>
                <strong>{item[1]} ks</strong>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}