import { initializeApp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import {
  getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot, writeBatch
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

(function(){

  var firebaseConfig = {
    apiKey: "AIzaSyB5lALYHfkk3dvzlmx6ufKuRbeq-f38DUQ",
    authDomain: "b-epargne.firebaseapp.com",
    projectId: "b-epargne",
    storageBucket: "b-epargne.firebasestorage.app",
    messagingSenderId: "185236872768",
    appId: "1:185236872768:web:de6a85cef2edeaca0709a5"
  };
  var firebaseApp = initializeApp(firebaseConfig);
  var auth = getAuth(firebaseApp);
  var db = getFirestore(firebaseApp);
  var unsubscribeTx = null;

  var STORAGE_KEY = "beranger-epargne:transactions";

  var EXPENSE_CATS = ["Logement","Alimentation","Transport","Santé","Abonnements","Loisirs","Achats","Éducation","Épargne / Investissement","Rémunération (vers perso)","Charges business","Autres"];
  var INCOME_CATS = ["Salaire","Freelance","Vente / CA","Rendement","Rémunération (depuis business)","Cadeau","Autre revenu"];
  var SAVINGS_CAT = "Épargne / Investissement";
  var PAYROLL_OUT = "Rémunération (vers perso)";
  var PAYROLL_IN = "Rémunération (depuis business)";
  var PERSONAL_ID = "personnel";
  var BUSINESS_KEY = "beranger-epargne:businesses";
  var ACTIVITY_KEY = "beranger-epargne:activities";
  var FORECAST_KEY = "beranger-epargne:forecasts";
  var CAT_COLOR_VARS = {
    "Logement": "--cat-logement",
    "Alimentation": "--cat-alimentation",
    "Transport": "--cat-transport",
    "Santé": "--cat-sante",
    "Abonnements": "--cat-abonnements",
    "Loisirs": "--cat-loisirs",
    "Achats": "--cat-achats",
    "Éducation": "--cat-education"
  };

  var fmtMoney = new Intl.NumberFormat('fr-CA', { style:'currency', currency:'CAD', maximumFractionDigits:2 });

  function money(n){ return fmtMoney.format(n||0); }
  function pct(n){ return (n>=0?"+":"") + Math.round(n*100) + "%"; }
  function trendChip(cur, prev, goodWhenUp){
    if (!prev){
      return '<span class="tile-delta is-flat">— <span class="tile-delta-ctx">vs mois précédent</span></span>';
    }
    var change = (cur - prev) / prev;
    var flat = Math.abs(change) < 0.005;
    var up = change > 0;
    var good = goodWhenUp ? change >= 0 : change <= 0;
    var arrow = flat ? "→" : (up ? "↑" : "↓");
    var cls = flat ? "is-flat" : (good ? "is-pos" : "is-neg");
    return '<span class="tile-delta '+cls+'">'+arrow+' '+Math.round(Math.abs(change)*100)+'% <span class="tile-delta-ctx">vs mois précédent</span></span>';
  }
  function leftoverChip(leftover){
    if (leftover > 0) return '<span class="tile-delta is-pos">↑ à assigner à l’épargne</span>';
    if (leftover < 0) return '<span class="tile-delta is-neg">↓ dépassement ce mois-ci</span>';
    return '<span class="tile-delta is-flat">— équilibré</span>';
  }
  function monthKey(d){ return d.slice(0,7); }
  function todayISO(){ return localDateKey(new Date()); }
  function uid(){ return (crypto && crypto.randomUUID) ? crypto.randomUUID() : ("tx-" + Date.now() + "-" + Math.random().toString(36).slice(2)); }
  function shiftMonthKey(key, delta){
    var parts = key.split("-").map(Number);
    var d = new Date(parts[0], parts[1]-1+delta, 1);
    return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0");
  }
  function monthLabel(key){
    var parts = key.split("-").map(Number);
    var d = new Date(parts[0], parts[1]-1, 2);
    var s = new Intl.DateTimeFormat('fr-CA', { month:'long', year:'numeric' }).format(d);
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function monthShort(key){
    var parts = key.split("-").map(Number);
    var d = new Date(parts[0], parts[1]-1, 2);
    var s = new Intl.DateTimeFormat('fr-CA', { month:'short' }).format(d);
    return s.replace(".","");
  }
  function dayLabel(iso){
    var d = new Date(iso+"T00:00:00");
    var s = new Intl.DateTimeFormat('fr-CA', { weekday:'long', day:'numeric', month:'long' }).format(d);
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function escapeHtml(s){
    var d = document.createElement("div");
    d.textContent = s;
    return d.innerHTML.replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // ---- persistence (local to this browser/device) ----
  function loadTx(){
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch(e){
      console.error("Lecture du registre impossible", e);
      return [];
    }
  }
  function saveTx(list){
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
      return true;
    } catch(e){
      console.error("Écriture du registre impossible", e);
      alert("Impossible d'enregistrer : le stockage de cet appareil est peut-être plein. Exportez une copie de sauvegarde puis libérez de l'espace.");
      return false;
    }
  }

  function loadJson(key, fallback){
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch(e){
      console.error("Lecture des données impossible", key, e);
      return fallback;
    }
  }
  function saveJson(key, value){
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch(e){
      console.error("Écriture des données impossible", key, e);
      alert("Impossible d'enregistrer ces données. Exportez une sauvegarde et libérez de l'espace sur cet appareil.");
      return false;
    }
  }
  function loadBusinesses(){
    var list = loadJson(BUSINESS_KEY, []);
    if (!Array.isArray(list)) list = [];
    return loadBusinessesFromState(list);
  }
  function loadBusinessesFromState(list){
    var valid = list.filter(function(b){
      return b && typeof b.id === "string" && /^[A-Za-z0-9_-]+$/.test(b.id) &&
        typeof b.name === "string" && b.name.trim();
    }).map(function(b){
      return b.id === PERSONAL_ID
        ? { id:PERSONAL_ID, name:"Personnel", isLocked:true }
        : { id:b.id, name:b.name.trim().slice(0,60), isLocked:false };
    });
    if (!valid.some(function(b){ return b.id === PERSONAL_ID; })){
      valid.unshift({ id:PERSONAL_ID, name:"Personnel", isLocked:true });
    }
    return valid;
  }
  function businessIdFor(tx){
    return tx && tx.businessId || PERSONAL_ID;
  }
  function businessName(id){
    var found = state.businesses.find(function(b){ return b.id === id; });
    return found ? found.name : "Secteur supprimé";
  }
  function persistAllData(){
    saveTx(state.allTx);
    saveJson(BUSINESS_KEY, state.businesses);
    saveJson(ACTIVITY_KEY, state.activities);
    saveJson(FORECAST_KEY, state.forecasts);
  }
  function loadActivities(){
    var list = loadJson(ACTIVITY_KEY, []);
    return Array.isArray(list) ? list.filter(function(a){
      return a && typeof a.id === "string" && typeof a.date === "string";
    }) : [];
  }
  function loadForecasts(){
    var forecasts = loadJson(FORECAST_KEY, {});
    return forecasts && typeof forecasts === "object" && !Array.isArray(forecasts) ? forecasts : {};
  }

  var state = {
    allTx: loadTx().filter(function(t){ return t && typeof t === "object"; })
      .map(function(t){ return Object.assign({}, t, { businessId:businessIdFor(t) }); }),
    businesses: loadBusinesses(),
    activities: loadActivities(),
    forecasts: loadForecasts(),
    currentMonth: monthKey(todayISO()),
    selectedDate: todayISO(),
    businessFilter: "all",
    formType: "expense",
    editingId: null,
    user: null
  };
  saveTx(state.allTx);
  saveJson(BUSINESS_KEY, state.businesses);

  // ---- compte Google + synchronisation Firestore ----
  function setSyncStatus(text, cls){
    var el = document.getElementById("syncStatus");
    el.textContent = text;
    el.className = "sync-status " + (cls || "");
  }

  function attachCloudSync(uid){
    setSyncStatus("Synchronisation…", "syncing");
    var colRef = collection(db, "users", uid, "transactions");

    // migration ponctuelle : envoie les opérations locales pas encore dans le cloud
    var localTx = loadTx();
    if (localTx.length){
      var batch = writeBatch(db);
      localTx.forEach(function(t){ batch.set(doc(colRef, t.id), t, { merge: true }); });
      batch.commit().catch(function(e){ console.error("Migration vers Firestore impossible", e); });
    }

    unsubscribeTx = onSnapshot(colRef, function(snap){
      var list = [];
      snap.forEach(function(d){
        var tx = d.data();
        list.push(Object.assign({}, tx, { businessId:businessIdFor(tx) }));
      });
      state.allTx = list;
      saveTx(list); // copie locale, pour lecture hors-ligne même connecté
      render();
      setSyncStatus("Synchronisé", "synced");
    }, function(err){
      console.error("Écoute Firestore impossible", err);
      state.allTx = loadTx();
      render();
      setSyncStatus("Hors ligne — dernière copie locale affichée", "offline");
    });
  }

  function detachCloudSync(){
    if (unsubscribeTx){ unsubscribeTx(); unsubscribeTx = null; }
    setSyncStatus("", "");
  }

  onAuthStateChanged(auth, function(user){
    state.user = user;
    var signInBtn = document.getElementById("signInBtn");
    var userChip = document.getElementById("userChip");
    if (user){
      signInBtn.hidden = true;
      userChip.hidden = false;
      document.getElementById("userAvatar").src = user.photoURL || "icons/logo.png";
      document.getElementById("userName").textContent = user.displayName || user.email || "Connecté·e";
      attachCloudSync(user.uid);
    } else {
      signInBtn.hidden = false;
      userChip.hidden = true;
      detachCloudSync();
      state.allTx = loadTx();
      render();
    }
  });

  document.getElementById("signInBtn").addEventListener("click", function(){
    signInWithPopup(auth, new GoogleAuthProvider()).catch(function(e){
      console.error("Connexion Google impossible", e);
      alert("La connexion a échoué. Vérifiez votre connexion internet et réessayez.");
    });
  });
  document.getElementById("signOutBtn").addEventListener("click", function(){
    signOut(auth);
  });

  function persistTx(tx){
    if (state.user){
      setDoc(doc(db, "users", state.user.uid, "transactions", tx.id), tx).catch(function(e){
        console.error("Écriture Firestore impossible", e);
        setSyncStatus("Erreur de synchronisation", "offline");
      });
    } else {
      if (!state.allTx.some(function(t){ return t.id === tx.id; })) state.allTx.push(tx);
      saveTx(state.allTx);
      render();
    }
  }

  function removeTx(id){
    if (state.user){
      deleteDoc(doc(db, "users", state.user.uid, "transactions", id)).catch(function(e){
        console.error("Suppression Firestore impossible", e);
        setSyncStatus("Erreur de synchronisation", "offline");
      });
    } else {
      state.allTx = state.allTx.filter(function(x){ return x.id !== id; });
      saveTx(state.allTx);
    }
  }

  // ---- theme (light/dark/auto), CSS already defines the variables ----
  var THEME_KEY = "beranger-epargne:theme";
  var THEME_LABELS = { system: "Thème : auto", light: "Thème : clair", dark: "Thème : sombre" };
  function currentTheme(){
    var t = localStorage.getItem(THEME_KEY);
    return (t === "light" || t === "dark") ? t : "system";
  }
  function applyTheme(t){
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
    else document.documentElement.removeAttribute("data-theme");
    document.getElementById("themeToggle").textContent = THEME_LABELS[t];
  }
  applyTheme(currentTheme());
  document.getElementById("themeToggle").addEventListener("click", function(){
    var order = ["system","light","dark"];
    var next = order[(order.indexOf(currentTheme())+1) % order.length];
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next);
  });

  function populateCategorySelect(){
    var sel = document.getElementById("fCategory");
    var list = state.formType === "income" ? INCOME_CATS : EXPENSE_CATS;
    sel.innerHTML = list.map(function(c){ return '<option value="'+c+'">'+c+'</option>'; }).join("");
  }

  function populateBusinessSelects(){
    var selects = [
      { el:document.getElementById("fBusiness"), selected:document.getElementById("fBusiness").value || PERSONAL_ID },
      { el:document.getElementById("activityBusiness"), selected:document.getElementById("activityBusiness").value || PERSONAL_ID },
      { el:document.getElementById("ledgerBusinessFilter"), selected:state.businessFilter }
    ];
    selects.forEach(function(item){
      var isFilter = item.el.id === "ledgerBusinessFilter";
      var options = isFilter ? '<option value="all">Tous les secteurs</option>' : "";
      options += state.businesses.map(function(b){
        return '<option value="'+escapeHtml(b.id)+'">'+escapeHtml(b.name)+'</option>';
      }).join("");
      item.el.innerHTML = options;
      item.el.value = isFilter ? state.businessFilter : item.selected;
      if (!item.el.value) item.el.value = PERSONAL_ID;
    });
  }

  document.getElementById("fDate").value = todayISO();
  populateCategorySelect();
  populateBusinessSelects();
  document.getElementById("activityBusiness").value = PERSONAL_ID;

  document.getElementById("ledgerBusinessFilter").addEventListener("change", function(){
    state.businessFilter = this.value;
    render();
  });

  document.getElementById("btnExpense").addEventListener("click", function(){ setFormType("expense"); });
  document.getElementById("btnIncome").addEventListener("click", function(){ setFormType("income"); });
  function setFormType(t){
    state.formType = t;
    var bExp = document.getElementById("btnExpense"), bInc = document.getElementById("btnIncome");
    bExp.classList.toggle("active", t==="expense");
    bExp.setAttribute("aria-pressed", t==="expense" ? "true" : "false");
    bInc.classList.toggle("active", t==="income");
    bInc.setAttribute("aria-pressed", t==="income" ? "true" : "false");
    populateCategorySelect();
  }

  document.getElementById("prevMonth").addEventListener("click", function(){
    state.currentMonth = shiftMonthKey(state.currentMonth, -1);
    render();
  });
  document.getElementById("nextMonth").addEventListener("click", function(){
    state.currentMonth = shiftMonthKey(state.currentMonth, 1);
    render();
  });
  document.getElementById("gotoToday").addEventListener("click", function(){
    state.currentMonth = monthKey(todayISO());
    render();
  });

  document.getElementById("addForm").addEventListener("submit", function(e){
    e.preventDefault();
    var amount = parseFloat(document.getElementById("fAmount").value);
    if (!amount || amount <= 0) return;
    var date = document.getElementById("fDate").value || todayISO();
    var category = document.getElementById("fCategory").value;
    var note = document.getElementById("fNote").value.trim();

    var tx;
    if (state.editingId){
      tx = state.allTx.find(function(t){ return t.id === state.editingId; });
      if (!tx) return;
      tx.type = state.formType;
      tx.amount = Math.round(amount*100)/100;
      tx.category = category;
      tx.note = note;
      tx.date = date;
      tx.businessId = document.getElementById("fBusiness").value || PERSONAL_ID;
    } else {
      tx = {
        id: uid(),
        type: state.formType,
        amount: Math.round(amount*100)/100,
        category: category,
        note: note,
        date: date,
        businessId: document.getElementById("fBusiness").value || PERSONAL_ID,
        createdAt: new Date().toISOString()
      };
    }
    if (tx.pairedTransferId){
      var paired = state.allTx.find(function(t){ return t.id === tx.pairedTransferId; });
      var isPayroll = (tx.type === "expense" && tx.category === PAYROLL_OUT) ||
        (tx.type === "income" && tx.category === PAYROLL_IN);
      if (isPayroll && paired){
        paired.amount = tx.amount;
        paired.note = tx.note;
        paired.date = tx.date;
        persistTx(paired);
      } else {
        if (paired) removeTx(paired.id);
        delete tx.pairedTransferId;
      }
      persistTx(tx);
    } else if (tx.type === "expense" && tx.category === PAYROLL_OUT && tx.businessId !== PERSONAL_ID){
      var paymentId = uid();
      tx.pairedTransferId = paymentId;
      var payment = {
        id:paymentId,
        type:"income",
        amount:tx.amount,
        category:PAYROLL_IN,
        note:tx.note,
        date:tx.date,
        businessId:PERSONAL_ID,
        pairedTransferId:tx.id,
        createdAt:tx.createdAt
      };
      persistTx(tx);
      persistTx(payment);
    } else {
      persistTx(tx);
    }
    stopEditing();
  });

  document.getElementById("cancelEditBtn").addEventListener("click", function(){
    stopEditing();
  });

  function startEdit(id){
    var t = state.allTx.find(function(x){ return x.id === id; });
    if (!t) return;
    state.editingId = id;
    setFormType(t.type);
    document.getElementById("fAmount").value = t.amount;
    document.getElementById("fCategory").value = t.category;
    document.getElementById("fNote").value = t.note || "";
    document.getElementById("fDate").value = t.date;
    populateBusinessSelects();
    document.getElementById("fBusiness").value = businessIdFor(t);
    document.getElementById("submitBtn").textContent = "Enregistrer";
    document.getElementById("cancelEditBtn").hidden = false;
    document.getElementById("addForm").scrollIntoView({ behavior:"smooth", block:"nearest" });
    document.getElementById("fAmount").focus();
    renderLedgerHighlight();
  }

  function stopEditing(){
    state.editingId = null;
    document.getElementById("addForm").reset();
    document.getElementById("fDate").value = todayISO();
    setFormType("expense");
    populateBusinessSelects();
    document.getElementById("fBusiness").value = PERSONAL_ID;
    document.getElementById("submitBtn").textContent = "Ajouter";
    document.getElementById("cancelEditBtn").hidden = true;
  }

  function renderLedgerHighlight(){
    document.querySelectorAll("#ledgerList .row").forEach(function(row){
      row.classList.toggle("editing", row.getAttribute("data-id") === state.editingId);
    });
  }

  function deleteTx(id){
    var t = state.allTx.find(function(x){ return x.id === id; });
    var label = t ? ((t.note || t.category) + " — " + money(t.amount)) : "cette opération";
    if (!confirm("Supprimer " + label + " ? Cette action est irréversible.")) return;
    if (state.editingId === id) stopEditing();
    var pairedId = t && t.pairedTransferId;
    removeTx(id);
    if (pairedId) removeTx(pairedId);
    if (!state.user) render();
  }

  // ---- export / import ----
  document.getElementById("exportBtn").addEventListener("click", function(){
    var backup = {
      format:"beranger-epargne",
      version:2,
      exportedAt:new Date().toISOString(),
      transactions:state.allTx,
      businesses:state.businesses,
      activities:state.activities,
      forecasts:state.forecasts
    };
    var blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    var stamp = todayISO();
    a.href = url;
    a.download = "beranger-epargne-" + stamp + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  });

  document.getElementById("importBtn").addEventListener("click", function(){
    document.getElementById("importFile").click();
  });
  document.getElementById("importFile").addEventListener("change", function(e){
    var file = e.target.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function(){
      try {
        var incoming = JSON.parse(reader.result);
        var backup = Array.isArray(incoming) ? { transactions:incoming } : incoming;
        if (!backup || !Array.isArray(backup.transactions)) throw new Error("format inattendu");

        var businessIds = new Set(state.businesses.map(function(b){ return b.id; }));
        var businesses = Array.isArray(backup.businesses) ? backup.businesses : [];
        businesses.forEach(function(b){
          if (b && typeof b.id === "string" && /^[A-Za-z0-9_-]+$/.test(b.id) &&
              typeof b.name === "string" && b.name.trim() &&
              b.id !== PERSONAL_ID && !businessIds.has(b.id)){
            state.businesses.push({ id:b.id, name:b.name.trim().slice(0,60), isLocked:false });
            businessIds.add(b.id);
          }
        });
        state.businesses = loadBusinessesFromState(state.businesses);

        var existingIds = new Set(state.allTx.map(function(t){ return t.id; }));
        var added = 0;
        backup.transactions.forEach(function(t){
          if (t && typeof t.id === "string" && /^[A-Za-z0-9_-]+$/.test(t.id) && !existingIds.has(t.id) &&
              typeof t.amount === "number" && Number.isFinite(t.amount) && t.amount > 0 &&
              typeof t.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.date) &&
              (t.type === "income" || t.type === "expense")){
            existingIds.add(t.id);
            added++;
            var category = t.category;
            if (category === "Rendement / Placement") category = "Rendement";
            var categories = t.type === "income" ? INCOME_CATS : EXPENSE_CATS;
            var importedTx = {
              id:t.id,
              type:t.type,
              amount:Math.round(t.amount*100)/100,
              category:typeof category === "string" && categories.indexOf(category) !== -1
                ? category : (t.type === "income" ? "Autre revenu" : "Autres"),
              note:typeof t.note === "string" ? t.note.slice(0,240) : "",
              date:t.date,
              businessId:businessIds.has(t.businessId) ? t.businessId : PERSONAL_ID,
              createdAt:typeof t.createdAt === "string" ? t.createdAt : new Date().toISOString()
            };
            if (typeof t.pairedTransferId === "string" && /^[A-Za-z0-9_-]+$/.test(t.pairedTransferId)){
              importedTx.pairedTransferId = t.pairedTransferId;
            }
            state.allTx.push(importedTx);
            if (state.user) persistTx(importedTx);
          }
        });
        var activityIds = new Set(state.activities.map(function(a){ return a.id; }));
        (Array.isArray(backup.activities) ? backup.activities : []).forEach(function(a){
          if (a && typeof a.id === "string" && /^[A-Za-z0-9_-]+$/.test(a.id) &&
              !activityIds.has(a.id) && typeof a.date === "string" &&
              /^\d{4}-\d{2}-\d{2}$/.test(a.date)){
            a.businessId = businessIds.has(a.businessId) ? a.businessId : PERSONAL_ID;
            state.activities.push({
              id:a.id,
              date:a.date,
              businessId:a.businessId,
              hours:typeof a.hours === "number" && Number.isFinite(a.hours) ? Math.min(24, Math.max(0, a.hours)) : null,
              task:typeof a.task === "string" ? a.task.slice(0,160) : "",
              client:typeof a.client === "string" ? a.client.slice(0,120) : "",
              note:typeof a.note === "string" ? a.note.slice(0,240) : "",
              createdAt:typeof a.createdAt === "string" ? a.createdAt : new Date().toISOString()
            });
            activityIds.add(a.id);
          }
        });
        if (backup.forecasts && typeof backup.forecasts === "object" && !Array.isArray(backup.forecasts)){
          Object.keys(backup.forecasts).forEach(function(key){
            var value = backup.forecasts[key];
            if (/^\d{4}-\d{2}$/.test(key) && typeof value === "number" && Number.isFinite(value) && value >= 0){
              state.forecasts[key] = value;
            }
          });
        }
        persistAllData();
        render();
        alert(added + " opération(s) importée(s).");
      } catch(err){
        console.error("Import JSON impossible", err);
        alert("Ce fichier ne ressemble pas à une sauvegarde valide de Béranger Épargne.");
      }
      document.getElementById("importFile").value = "";
    };
    reader.readAsText(file);
  });

  document.getElementById("businessForm").addEventListener("submit", function(e){
    e.preventDefault();
    var input = document.getElementById("businessName");
    var name = input.value.trim();
    if (!name) return;
    if (state.businesses.some(function(b){ return b.name.toLocaleLowerCase() === name.toLocaleLowerCase(); })){
      alert("Un secteur porte déjà ce nom.");
      return;
    }
    state.businesses.push({ id:"business-"+uid(), name:name.slice(0,60), isLocked:false });
    persistAllData();
    input.value = "";
    render();
  });

  document.getElementById("businessList").addEventListener("click", function(e){
    var button = e.target.closest("button[data-action]");
    if (!button) return;
    var business = state.businesses.find(function(b){ return b.id === button.dataset.id; });
    if (!business || business.isLocked) return;
    if (button.dataset.action === "rename"){
      var name = prompt("Nouveau nom du secteur :", business.name);
      if (name === null) return;
      name = name.trim();
      if (!name) { alert("Le nom du secteur ne peut pas être vide."); return; }
      if (state.businesses.some(function(b){ return b.id !== business.id && b.name.toLocaleLowerCase() === name.toLocaleLowerCase(); })){
        alert("Un secteur porte déjà ce nom.");
        return;
      }
      business.name = name.slice(0,60);
    } else if (button.dataset.action === "delete"){
      var inUse = state.allTx.some(function(t){ return businessIdFor(t) === business.id; }) ||
        state.activities.some(function(a){ return a.businessId === business.id; });
      if (inUse){
        alert("Ce secteur est lié à des opérations ou activités. Réaffectez-les avant de le supprimer.");
        return;
      }
      if (!confirm("Supprimer le secteur « "+business.name+" » ?")) return;
      state.businesses = state.businesses.filter(function(b){ return b.id !== business.id; });
      if (state.businessFilter === business.id) state.businessFilter = "all";
    }
    persistAllData();
    render();
  });

  document.getElementById("saveForecast").addEventListener("click", function(){
    var value = document.getElementById("forecastAmount").value;
    if (value === ""){
      delete state.forecasts[state.currentMonth];
    } else {
      var amount = Number(value);
      if (!Number.isFinite(amount) || amount < 0){
        alert("Saisissez un montant de prévision valide.");
        return;
      }
      state.forecasts[state.currentMonth] = Math.round(amount*100)/100;
    }
    persistAllData();
    render();
  });

  function localDateKey(date){
    return date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0")+"-"+String(date.getDate()).padStart(2,"0");
  }
  document.getElementById("activityForm").addEventListener("submit", function(e){
    e.preventDefault();
    var hoursInput = document.getElementById("activityHours").value;
    var hours = hoursInput === "" ? null : Number(hoursInput);
    var task = document.getElementById("activityTask").value.trim();
    var client = document.getElementById("activityClient").value.trim();
    var note = document.getElementById("activityNote").value.trim();
    var activityBusinessId = document.getElementById("activityBusiness").value || PERSONAL_ID;
    if (hours !== null && (!Number.isFinite(hours) || hours <= 0 || hours > 24)){
      alert("Les heures doivent être comprises entre 0 et 24.");
      return;
    }
    if (hours === null && !task && !client && !note){
      alert("Ajoutez au moins une heure, une action, un client ou une note.");
      return;
    }
    state.activities.push({
      id:"activity-"+uid(),
      businessId:activityBusinessId,
      date:state.selectedDate,
      hours:hours,
      task:task.slice(0,160),
      client:client.slice(0,120),
      note:note.slice(0,240),
      createdAt:new Date().toISOString()
    });
    persistAllData();
    this.reset();
    document.getElementById("activityBusiness").value = activityBusinessId;
    render();
  });
  document.getElementById("dayPicker").addEventListener("click", function(e){
    var button = e.target.closest("button[data-date]");
    if (!button) return;
    state.selectedDate = button.dataset.date;
    render();
  });
  document.getElementById("activityList").addEventListener("click", function(e){
    var button = e.target.closest("button[data-delete]");
    if (!button) return;
    if (!confirm("Supprimer cette activité ?")) return;
    state.activities = state.activities.filter(function(a){ return a.id !== button.dataset.delete; });
    persistAllData();
    render();
  });

  function renderBusinessManagement(){
    var el = document.getElementById("businessList");
    el.innerHTML = state.businesses.map(function(b){
      return '<div class="business-row"><span>'+escapeHtml(b.name)+'</span>'
        + (b.isLocked ? '<span class="locked-label">Toujours présent</span>' :
          '<div class="business-actions"><button type="button" data-action="rename" data-id="'+escapeHtml(b.id)+'">Renommer</button>'
          + '<button type="button" data-action="delete" data-id="'+escapeHtml(b.id)+'" aria-label="Supprimer '+escapeHtml(b.name)+'">Supprimer</button></div>')
        + '</div>';
    }).join("");
  }

  function renderAnnualAndBusinesses(){
    var year = state.currentMonth.slice(0,4);
    document.getElementById("yearLabel").textContent = year;
    var yearTx = state.allTx.filter(function(t){ return t.date.slice(0,4) === year; });
    var yearly = summarize(yearTx);
    document.getElementById("annualSummary").innerHTML =
      reportLine("Entrées", money(yearly.income), null) +
      reportLine("Sorties", money(yearly.expense + yearly.savings), null) +
      reportLine("Solde net", money(yearly.income - yearly.expense - yearly.savings), null);

    var netByBusiness = state.businesses.map(function(b){
      var txs = yearTx.filter(function(t){ return businessIdFor(t) === b.id; });
      var inTotal = txs.filter(function(t){ return t.type === "income"; })
        .reduce(function(sum,t){ return sum+t.amount; },0);
      var outTotal = txs.filter(function(t){ return t.type === "expense" && t.category !== SAVINGS_CAT; })
        .reduce(function(sum,t){ return sum+t.amount; },0);
      return { business:b, net:inTotal-outTotal };
    });
    var max = Math.max(1, netByBusiness.reduce(function(m,x){ return Math.max(m,Math.abs(x.net)); },0));
    document.getElementById("businessNetBars").innerHTML = netByBusiness.map(function(item){
      var width = item.net === 0 ? 0 : Math.max(3,Math.round(Math.abs(item.net)/max*100));
      var tone = item.net < 0 ? "negative" : "positive";
      return '<div class="business-net"><div class="bar-top"><span>'+escapeHtml(item.business.name)+'</span><span class="num">'+money(item.net)+'</span></div>'
        + '<div class="bar-track"><div class="bar-fill '+tone+'" style="width:'+width+'%"></div></div></div>';
    }).join("");

    var monthTx = txForMonth(state.currentMonth);
    document.getElementById("businessMonthList").innerHTML = state.businesses.map(function(b){
      var txs = monthTx.filter(function(t){ return businessIdFor(t) === b.id; });
      var result = txs.reduce(function(sum,t){
        if (t.type === "income") return sum+t.amount;
        return sum-(t.category === SAVINGS_CAT ? 0 : t.amount);
      },0);
      var income = txs.filter(function(t){ return t.type === "income"; })
        .reduce(function(sum,t){ return sum+t.amount; },0);
      var expense = txs.filter(function(t){ return t.type === "expense" && t.category !== SAVINGS_CAT; })
        .reduce(function(sum,t){ return sum+t.amount; },0);
      return '<div class="business-month-row"><div><strong>'+escapeHtml(b.name)+'</strong><span class="hint">'+money(income)+' d’entrées · '+money(expense)+' de sorties</span></div>'
        + '<span class="num '+(result < 0 ? "negative-text" : "positive-text")+'">'+money(result)+'</span></div>';
    }).join("");
  }

  function renderForecast(cur){
    var amount = state.forecasts[state.currentMonth];
    var input = document.getElementById("forecastAmount");
    input.value = typeof amount === "number" ? amount : "";
    var summary = document.getElementById("forecastSummary");
    if (typeof amount !== "number"){
      summary.innerHTML = '<p class="hint">Aucune prévision enregistrée pour ce mois.</p>';
      return;
    }
    var actual = txForMonth(state.currentMonth).filter(function(t){
      return t.type === "income" && t.category !== PAYROLL_IN;
    }).reduce(function(sum,t){ return sum+t.amount; },0);
    var delta = actual - amount;
    var progress = amount > 0 ? Math.min(100,Math.round(actual/amount*100)) : (actual > 0 ? 100 : 0);
    summary.innerHTML = '<div class="forecast-values"><span>Réel <strong class="num">'+money(actual)+'</strong></span>'
      + '<span>Prévu <strong class="num">'+money(amount)+'</strong></span>'
      + '<span class="'+(delta >= 0 ? "positive-text" : "negative-text")+'">Écart <strong class="num">'+(delta >= 0 ? "+" : "−")+money(Math.abs(delta))+'</strong></span></div>'
      + '<div class="bar-track forecast-track"><div class="bar-fill '+(delta >= 0 ? "positive" : "negative")+'" style="width:'+progress+'%"></div></div>'
      + '<p class="hint">'+progress+'% de la prévision atteinte</p>';
  }

  function renderActivity(){
    var picker = document.getElementById("dayPicker");
    var selected = new Date(state.selectedDate+"T00:00:00");
    var days = [];
    for (var i=6; i>=0; i--){
      var date = new Date(selected);
      date.setDate(selected.getDate()-i);
      days.push(date);
    }
    picker.innerHTML = days.map(function(date){
      var key = localDateKey(date);
      var weekday = new Intl.DateTimeFormat("fr-CA",{weekday:"short"}).format(date).replace(".","");
      return '<button type="button" data-date="'+key+'" class="'+(key === state.selectedDate ? "selected" : "")+'" aria-pressed="'+(key === state.selectedDate)+'">'
        + '<span>'+escapeHtml(weekday)+'</span><strong>'+date.getDate()+'</strong></button>';
    }).join("");

    var dailyTx = state.allTx.filter(function(t){ return t.date === state.selectedDate; });
    var daily = summarize(dailyTx);
    var activities = state.activities.filter(function(a){ return a.date === state.selectedDate; });
    var hours = activities.reduce(function(sum,a){ return sum+(typeof a.hours === "number" ? a.hours : 0); },0);
    var actions = activities.filter(function(a){ return a.task; }).length;
    var clients = activities.filter(function(a){ return a.client; }).length;
    document.getElementById("activitySummary").innerHTML =
      '<div><span>Entrées du jour</span><strong class="num positive-text">'+money(daily.income)+'</strong></div>'
      + '<div><span>Sorties du jour</span><strong class="num negative-text">'+money(daily.expense+daily.savings)+'</strong></div>'
      + '<div><span>Heures loggées</span><strong class="num">'+hours.toLocaleString("fr-CA")+' h</strong></div>'
      + '<div><span>Actions / clients</span><strong class="num">'+actions+' / '+clients+'</strong></div>';
    var list = document.getElementById("activityList");
    if (!activities.length){
      list.innerHTML = '<div class="empty">Aucune activité enregistrée pour cette journée.</div>';
      return;
    }
    activities.sort(function(a,b){ return (b.createdAt||"").localeCompare(a.createdAt||""); });
    list.innerHTML = activities.map(function(a){
      var details = [];
      if (a.hours) details.push(escapeHtml(String(a.hours))+" h");
      if (a.task) details.push(escapeHtml(a.task));
      if (a.client) details.push("Client : "+escapeHtml(a.client));
      if (a.note) details.push(escapeHtml(a.note));
      return '<div class="activity-row"><div><strong>'+escapeHtml(businessName(a.businessId))+'</strong>'
        + '<p>'+details.join('<span class="activity-separator"> · </span>')+'</p></div>'
        + '<button type="button" data-delete="'+escapeHtml(a.id)+'" aria-label="Supprimer cette activité">Supprimer</button></div>';
    }).join("");
  }

  function txForMonth(key){
    return state.allTx.filter(function(t){ return monthKey(t.date) === key; });
  }

  function summarize(txs){
    var income = 0, expense = 0, savings = 0;
    var byCat = {};
    txs.forEach(function(t){
      if (t.type === "income"){
        if (t.category !== PAYROLL_IN) income += t.amount;
      } else {
        if (t.category === SAVINGS_CAT){ savings += t.amount; }
        else if (t.category !== PAYROLL_OUT){
          expense += t.amount;
          byCat[t.category] = (byCat[t.category]||0) + t.amount;
        }
      }
    });
    return { income:income, expense:expense, savings:savings, byCat:byCat, leftover: income - expense - savings };
  }

  function render(){
    document.getElementById("monthLabel").textContent = monthLabel(state.currentMonth);
    populateBusinessSelects();
    renderBusinessManagement();

    var monthTx = txForMonth(state.currentMonth);
    var prevKey = shiftMonthKey(state.currentMonth, -1);
    var prevTx = txForMonth(prevKey);
    var cur = summarize(monthTx);
    var prev = summarize(prevTx);

    document.getElementById("tileIn").textContent = money(cur.income);
    document.getElementById("tileOut").textContent = money(cur.expense);
    document.getElementById("tileSave").textContent = money(cur.savings);
    document.getElementById("tileLeft").textContent = money(cur.leftover);
    document.getElementById("tileLeftCard").dataset.tone = cur.leftover < 0 ? "danger" : "neutral";

    document.getElementById("tileInSub").innerHTML = trendChip(cur.income, prev.income, true);
    document.getElementById("tileOutSub").innerHTML = trendChip(cur.expense, prev.expense, false);
    document.getElementById("tileSaveSub").innerHTML = trendChip(cur.savings, prev.savings, true);
    document.getElementById("tileLeftSub").innerHTML = leftoverChip(cur.leftover);

    var visibleTx = state.businessFilter === "all" ? monthTx : monthTx.filter(function(t){
      return businessIdFor(t) === state.businessFilter;
    });
    document.getElementById("txCount").textContent = visibleTx.length + (visibleTx.length>1 ? " opérations" : " opération");

    renderLedger(visibleTx);
    renderReport(cur, prev, prevKey, monthTx);
    renderCategoryBars(cur.byCat, cur.expense);
    renderTrend();
    renderSuggestions(cur, prev, monthTx, prevTx);
    renderAnnualAndBusinesses();
    renderForecast(cur);
    renderActivity();
  }

  function renderLedger(monthTx){
    var el = document.getElementById("ledgerList");
    if (!monthTx.length){
      el.innerHTML = '<div class="empty">Aucune opération pour ce mois. Ajoutez votre première entrée ou sortie ci-dessus.</div>';
      return;
    }
    var sorted = monthTx.slice().sort(function(a,b){
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.createdAt||"").localeCompare(a.createdAt||"");
    });
    var groups = [];
    var lastDate = null;
    sorted.forEach(function(t){
      if (t.date !== lastDate){ groups.push({date:t.date, items:[]}); lastDate = t.date; }
      groups[groups.length-1].items.push(t);
    });
    el.innerHTML = groups.map(function(g){
      var rows = g.items.map(function(t){
        var cls = t.type === "income" ? "in" : (t.category === SAVINGS_CAT ? "save" : "out");
        var sign = t.type === "income" ? "+" : "−";
        var label = t.note ? escapeHtml(t.note) : escapeHtml(t.category);
        return '<div class="row" data-id="'+escapeHtml(t.id)+'">'
          + '<div class="desc">'
          +   '<span class="note" title="'+label+'">'+ label +'</span>'
          +   '<span class="pill" style="color:'+catColor(t)+'"><span class="dot"></span>'+escapeHtml(t.category)+' · '+escapeHtml(businessName(businessIdFor(t)))+'</span>'
          + '</div>'
          + '<span class="amt num '+cls+'">'+sign+' '+money(t.amount)+'</span>'
          + '<button class="del" data-id="'+escapeHtml(t.id)+'" aria-label="Supprimer"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m-11 0 1 14h12l1-14m-9 4v6m4-6v6"/></svg></button>'
          + '</div>';
      }).join("");
      return '<div class="day-group"><div class="day-head">'+dayLabel(g.date)+'</div>'+rows+'</div>';
    }).join("");
    el.querySelectorAll(".del").forEach(function(btn){
      btn.addEventListener("click", function(e){
        e.stopPropagation();
        deleteTx(btn.getAttribute("data-id"));
      });
    });
    el.querySelectorAll(".row").forEach(function(row){
      row.addEventListener("click", function(e){
        if (e.target.closest(".del")) return;
        startEdit(row.getAttribute("data-id"));
      });
    });
    renderLedgerHighlight();
  }

  function catColor(t){
    if (t.type === "income") return "var(--ledger)";
    if (t.category === SAVINGS_CAT) return "var(--brass)";
    var v = CAT_COLOR_VARS[t.category];
    return v ? "var("+v+")" : "var(--muted)";
  }

  function topCategory(byCat){
    var best = null;
    Object.keys(byCat).forEach(function(c){
      if (!best || byCat[c] > byCat[best]) best = c;
    });
    return best;
  }

  function renderReport(cur, prev, prevKey, monthTx){
    var el = document.getElementById("reportBody");
    if (!monthTx.length){
      el.innerHTML = '<div class="empty" style="padding:6px 0;">Le rapport se remplira dès la première opération saisie ce mois-ci.</div>';
      return;
    }
    var top = topCategory(cur.byCat);
    var topShare = top && cur.expense ? Math.round((cur.byCat[top]/cur.expense)*100) : 0;

    var lines = "";
    lines += reportLine("Entrées", money(cur.income), prev.income ? (cur.income-prev.income)/prev.income : null);
    lines += reportLine("Sorties courantes", money(cur.expense), prev.expense ? (cur.expense-prev.expense)/prev.expense : null);
    lines += reportLine("Épargne", money(cur.savings), prev.savings ? (cur.savings-prev.savings)/prev.savings : null);
    if (top) lines += reportLine("Plus grosse catégorie", escapeHtml(top) + " · " + topShare + "%", null);

    var note = "Ce mois-ci, "+ (cur.leftover>=0 ? "il vous reste " + money(cur.leftover) + " non assigné après vos sorties et votre épargne." : "vos sorties et votre épargne dépassent vos entrées de " + money(Math.abs(cur.leftover)) + ".");
    if (prev.income || prev.expense){
      note += " Comparé à " + monthLabel(prevKey).split(" ")[0] + ", ";
      var parts = [];
      if (prev.income) parts.push("les entrées ont " + (cur.income>=prev.income?"augmenté":"diminué") + " de " + Math.abs(Math.round(((cur.income-prev.income)/prev.income)*100)) + "%");
      if (prev.expense) parts.push("les sorties ont " + (cur.expense>=prev.expense?"augmenté":"diminué") + " de " + Math.abs(Math.round(((cur.expense-prev.expense)/prev.expense)*100)) + "%");
      note += parts.join(" et ") + ".";
    }

    el.innerHTML = lines + '<div class="report-note">'+note+'</div>';
  }

  function reportLine(label, value, delta){
    var d = "";
    if (delta !== null && isFinite(delta)){
      d = '<span class="delta '+(delta>=0?"up":"down")+'">'+pct(delta)+'</span>';
    }
    return '<div class="report-line"><span class="lbl">'+label+'</span><span class="num">'+value+d+'</span></div>';
  }

  function renderCategoryBars(byCat, total){
    var el = document.getElementById("categoryBars");
    var cats = Object.keys(byCat).sort(function(a,b){ return byCat[b]-byCat[a]; });
    if (!cats.length){
      el.innerHTML = '<div class="empty" style="padding:6px 0;">Aucune sortie catégorisée pour l\'instant.</div>';
      return;
    }
    var max = byCat[cats[0]];
    el.innerHTML = cats.map(function(c){
      var w = Math.max(4, Math.round((byCat[c]/max)*100));
      var v = CAT_COLOR_VARS[c];
      var color = v ? "var("+v+")" : "var(--muted)";
      return '<div class="bar-row">'
        + '<div class="bar-top"><span class="cat">'+escapeHtml(c)+'</span><span class="amt num">'+money(byCat[c])+'</span></div>'
        + '<div class="bar-track"><div class="bar-fill" style="width:'+w+'%; background:'+color+'"></div></div>'
        + '</div>';
    }).join("");
  }

  function renderTrend(){
    var el = document.getElementById("trendStrip");
    var months = [];
    for (var i=5; i>=0; i--) months.push(shiftMonthKey(state.currentMonth, -i));
    var sums = months.map(function(k){
      var s = summarize(txForMonth(k));
      return { key:k, net: s.income - s.expense - s.savings };
    });
    var max = Math.max(1, Math.max.apply(null, sums.map(function(s){ return Math.abs(s.net); })));
    el.innerHTML = sums.map(function(s){
      var h = Math.max(3, Math.round((Math.abs(s.net)/max)*44));
      var cls = s.net > 0 ? "pos" : (s.net < 0 ? "neg" : "");
      var isCur = s.key === state.currentMonth;
      var label = monthLabel(s.key) + " : " + money(s.net);
      return '<div class="bar'+(isCur?' current':'')+'" tabindex="0" role="button" aria-label="'+label+'">'
        + '<span class="val">'+money(s.net)+'</span>'
        + '<div class="stick '+cls+'" style="height:'+h+'px"></div>'
        + '<div class="m">'+monthShort(s.key)+'</div></div>';
    }).join("");
    el.querySelectorAll(".bar").forEach(function(b){
      b.addEventListener("click", function(){
        var was = b.classList.contains("show");
        el.querySelectorAll(".bar").forEach(function(x){ x.classList.remove("show"); });
        b.classList.toggle("show", !was);
      });
      b.addEventListener("keydown", function(e){
        if (e.key === "Enter" || e.key === " "){ e.preventDefault(); b.click(); }
      });
    });
  }

  function renderSuggestions(cur, prev, monthTx, prevTx){
    var el = document.getElementById("suggestions");
    var tips = [];

    if (!monthTx.length){
      el.innerHTML = '<div class="empty" style="padding:6px 0;">Ajoutez quelques opérations pour recevoir des suggestions personnalisées.</div>';
      return;
    }

    if (cur.income > 0){
      var rate = (cur.income - cur.expense) / cur.income;
      if (rate < 0){
        tips.push(["critique", "Vos sorties dépassent vos entrées de "+money(Math.abs(cur.income-cur.expense))+" ce mois-ci. Passez en revue le registre pour repérer ce qui peut attendre le mois prochain."]);
      } else if (rate < 0.10){
        tips.push(["attention", "Votre taux d'épargne potentiel est de "+Math.round(rate*100)+"%. Viser 10 à 20% de vos entrées mises de côté chaque mois est un bon premier palier (règle du 50/30/20)."]);
      } else if (rate < 0.20){
        tips.push(["info", "Vous dégagez "+Math.round(rate*100)+"% de vos entrées avant épargne. Encore un petit effort pour atteindre la cible classique de 20%."]);
      } else {
        tips.push(["positif", "Vous dégagez "+Math.round(rate*100)+"% de vos entrées ce mois-ci. Assurez-vous que ce surplus est bien transféré en épargne plutôt que dépensé en fin de mois."]);
      }
    }

    if (cur.leftover > 1){
      tips.push(["attention", money(cur.leftover)+" n'est encore assigné à aucune catégorie d'épargne. Enregistrez ce montant en \""+SAVINGS_CAT+"\" pour qu'il fasse vraiment grossir votre capital plutôt que de se diluer dans les dépenses courantes."]);
    }

    var losses = state.businesses.map(function(b){
      var net = monthTx.filter(function(t){ return businessIdFor(t) === b.id; })
        .reduce(function(sum,t){
          if (t.type === "income") return sum+t.amount;
          return sum-(t.category === SAVINGS_CAT ? 0 : t.amount);
        },0);
      return { name:b.name, net:net };
    }).filter(function(b){ return b.net < 0; })
      .sort(function(a,b){ return a.net-b.net; });
    if (losses.length){
      tips.push(["attention", "Le secteur "+escapeHtml(losses[0].name)+" est en perte de "+money(Math.abs(losses[0].net))+" ce mois-ci. Vérifiez ses revenus et charges avant d’y réinvestir."]);
    }

    var top = topCategory(cur.byCat);
    if (top && cur.expense > 0){
      var share = cur.byCat[top] / cur.expense;
      if (share > 0.35){
        var advice = "Repérez les dépenses évitables ou reportables dans cette catégorie.";
        if (top === "Abonnements") advice = "Listez vos abonnements actifs : beaucoup de gens paient pour au moins un service qu'ils n'utilisent plus.";
        if (top === "Alimentation") advice = "Comparer les circulaires ou cuisiner davantage à la maison peut réduire ce poste sans changer votre mode de vie.";
        if (top === "Loisirs") advice = "Aucun besoin de tout couper : repérez une ou deux sorties du mois prochain à espacer.";
        tips.push(["info", escapeHtml(top)+" représente "+Math.round(share*100)+"% de vos sorties courantes ce mois-ci — c'est votre plus gros poste. "+advice]);
      }
    }

    Object.keys(cur.byCat).forEach(function(c){
      var before = prev.byCat[c];
      if (before && before > 5){
        var delta = (cur.byCat[c]-before)/before;
        if (delta > 0.20){
          tips.push(["attention", "La catégorie "+escapeHtml(c)+" a augmenté de "+Math.round(delta*100)+"% par rapport au mois dernier ("+money(before)+" → "+money(cur.byCat[c])+")."]);
        }
      }
    });

    var last3 = [0,1,2].map(function(i){ return summarize(txForMonth(shiftMonthKey(state.currentMonth, -i))); });
    var subsPersisted = last3.every(function(s){ return (s.byCat["Abonnements"]||0) > 0; });
    if (subsPersisted && last3[0].byCat["Abonnements"] > 0){
      tips.push(["info", "Des frais d'abonnement reviennent depuis au moins 3 mois ("+money(last3[0].byCat["Abonnements"])+" ce mois-ci). Une révision annuelle de ces services suffit souvent à dégager quelques dollars de plus par mois, sans rien sacrifier."]);
    }

    if (!tips.length){
      tips.push(["positif", "Rien d'alarmant à signaler ce mois-ci : votre registre est équilibré."]);
    }

    el.innerHTML = tips.slice(0,6).map(function(t){
      return '<div class="tip"><span class="dot '+t[0]+'"></span><p>'+t[1]+'</p></div>';
    }).join("");
  }

  // ---- installable PWA ----
  var deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", function(e){
    e.preventDefault();
    deferredPrompt = e;
    if (!localStorage.getItem("beranger-epargne:install-dismissed")){
      document.getElementById("installBanner").classList.add("show");
    }
  });
  document.getElementById("installBtn").addEventListener("click", function(){
    document.getElementById("installBanner").classList.remove("show");
    if (deferredPrompt) deferredPrompt.prompt();
  });
  document.getElementById("dismissInstall").addEventListener("click", function(){
    document.getElementById("installBanner").classList.remove("show");
    localStorage.setItem("beranger-epargne:install-dismissed", "1");
  });

  if ("serviceWorker" in navigator){
    window.addEventListener("load", function(){
      navigator.serviceWorker.register("service-worker.js").catch(function(err){
        console.error("Échec de l'enregistrement du service worker", err);
      });
    });
  }

  render();
})();
