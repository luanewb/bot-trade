// Long/Short Tracker Bridge v2.0.12 - Nút Đặt Lệnh, Stop-Limit Chốt Hòa & Mode Mạo Hiểm (Alt+B) trên TradingView
(function () {
  const oldPanel = document.getElementById("ls-tracker-floating-panel");
  if (oldPanel) oldPanel.remove();
  window.__LS_TRACKER_BRIDGE_LOADED__ = true;

  const BOT_URL = "http://localhost:8000";
  let autoSyncEnabled = true;
  let isMinimized = false;
  let detectedAccountBalance = 10000.0;
  let botAccountBalance = 0.0;
  let botUseAccountBalance = true;
  let botTradingMode = "PAPER";

  function syncBotHealth() {
    const applyHealth = (data) => {
      if (!data) return;
      if (typeof data.account_balance === "number" && data.account_balance > 0) {
        botAccountBalance = data.account_balance;
        detectedAccountBalance = data.account_balance;
      }
      if (typeof data.use_account_balance_for_risk === "boolean") {
        botUseAccountBalance = data.use_account_balance_for_risk;
      }
      if (data.mode) {
        botTradingMode = String(data.mode).toUpperCase();
      }
      const dot = document.getElementById("lst-dot");
      if (dot) dot.style.background = botTradingMode === "MAINNET" ? "#f43f5e" : (botTradingMode === "TESTNET" ? "#f59e0b" : "#10b981");
      if (typeof updateSideBadge === "function") updateSideBadge();
    };

    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ type: "CHECK_HEALTH", botUrl: BOT_URL }, (res) => {
        if (res && res.ok && res.data) applyHealth(res.data);
      });
    } else {
      fetch(`${BOT_URL}/api/health`)
        .then((r) => r.json())
        .then((d) => applyHealth(d))
        .catch(() => {});
    }
  }

  function parseTvNumber(str) {
    if (str === null || str === undefined) return NaN;
    const cleaned = String(str)
      .replace(/−/g, "-")
      .replace(/,/g, "")
      .replace(/[^0-9.\-]/g, "");
    if (!cleaned || cleaned === "-" || cleaned === ".") return NaN;
    return parseFloat(cleaned);
  }

  function detectTradingViewSymbol() {
    const selectors = [
      '#header-toolbar-symbol-search',
      '[data-name="legend-series-item"] [class*="title"]',
      'button[class*="symbolName"]'
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent && el.textContent.trim()) {
        return el.textContent.trim().toUpperCase();
      }
    }
    const titleMatch = document.title.match(/^([A-Z0-9._\-]+)/i);
    return titleMatch ? titleMatch[1].toUpperCase() : "BTCUSDT";
  }

  function isValidTrackerTuple(dir, entry, sl, tp) {
    if ((dir !== 1 && dir !== -1) || !(entry > 0) || !(sl > 0) || entry === sl) {
      return false;
    }
    if (dir === 1 && !(sl < entry)) return false;
    if (dir === -1 && !(sl > entry)) return false;
    if (tp > 0) {
      if (dir === 1 && !(tp > entry)) return false;
      if (dir === -1 && !(tp < entry)) return false;
    }
    return true;
  }

  function readIndicatorValuesFromLegend() {
    const candidates = Array.from(document.querySelectorAll('[data-name="legend-source-item"], [class*="sourcesWrapper"] > div'));

    for (const item of candidates) {
      const rawText = (item.textContent || "").replace(/−/g, "-");
      const lower = rawText.toLowerCase();

      if (!lower.includes("long/short") && !lower.includes("tracker") && !lower.includes("bot-trade")) {
        continue;
      }

      const leafNums = [];
      const allChildren = item.querySelectorAll("*");
      allChildren.forEach((el) => {
        if (el.children.length === 0) {
          const txt = (el.textContent || "").trim();
          if (/^[−\-]?\d+(?:,\d{3})*(?:\.\d+)?$/.test(txt)) {
            const n = parseTvNumber(txt);
            if (!isNaN(n)) leafNums.push(n);
          }
        }
      });

      if (leafNums.length >= 9) {
        const tail9 = leafNums.slice(-9);
        if (isValidTrackerTuple(tail9[0], tail9[1], tail9[2], tail9[3])) {
          return {
            dir: tail9[0],
            entry: tail9[1],
            sl: tail9[2],
            tp: tail9[3],
            volume: tail9[4] || 0,
            risk_pct: tail9[5] || 1.0,
            risk_usd: tail9[6] || 0,
            rr: tail9[7] || 2.0,
            leverage: tail9[8] || 20,
          };
        }
      }

      const matches = rawText.match(/-?\d+(?:,\d{3})*(?:\.\d+)?/g);
      if (matches && matches.length >= 9) {
        const allNums = matches.map((m) => parseTvNumber(m)).filter((n) => !isNaN(n));
        for (let i = allNums.length - 9; i >= 0; i--) {
          const w = allNums.slice(i, i + 9);
          if (isValidTrackerTuple(w[0], w[1], w[2], w[3])) {
            return {
              dir: w[0],
              entry: w[1],
              sl: w[2],
              tp: w[3],
              volume: w[4] || 0,
              risk_pct: w[5] || 1.0,
              risk_usd: w[6] || 0,
              rr: w[7] || 2.0,
              leverage: w[8] || 20,
            };
          }
        }
      }
    }
    return null;
  }

  const widget = document.createElement("div");
  widget.id = "ls-tracker-floating-panel";
  widget.style.cssText = `
    position: fixed;
    bottom: 42px;
    left: 60px;
    width: 325px;
    background: #131722;
    border: 1px solid #2a2e39;
    border-top: 3px solid #fcd535;
    border-radius: 10px;
    box-shadow: 0 12px 32px rgba(0,0,0,0.65);
    color: #e2e8f0;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    font-size: 12px;
    z-index: 999999;
    user-select: none;
  `;

  widget.innerHTML = `
    <div id="lst-header" style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#1e222d;border-radius:8px 8px 0 0;cursor:move;">
      <div style="display:flex;align-items:center;gap:6px;font-weight:700;font-size:12px;color:#fcd535;">
        <span id="lst-dot" style="width:8px;height:8px;border-radius:50%;background:#10b981;display:inline-block;"></span>
        <span>⚡ LONG/SHORT TRACKER v2.0.12</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;">
        <button id="lst-sync-now" title="Đọc lại giá từ biểu đồ ngay lập tức" style="background:#334155;border:none;color:#e2e8f0;border-radius:4px;cursor:pointer;font-size:10px;padding:2px 6px;font-weight:600;">🔄 Sync</button>
        <a href="${BOT_URL}" target="_blank" title="Mở bảng quản lý lệnh MT5 Dashboard" style="color:#38bdf8;text-decoration:none;font-size:11px;font-weight:600;">MT5 UI ↗</a>
        <button id="lst-min-btn" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:14px;padding:0 4px;">−</button>
      </div>
    </div>

    <div id="lst-body" style="padding:10px 12px;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
        <div style="display:flex;align-items:center;gap:6px;">
          <input id="lst-symbol" type="text" value="BTCUSDT" style="width:88px;background:#0b0e14;border:1px solid #334155;border-radius:4px;color:#fff;font-weight:700;font-size:12px;padding:3px 6px;text-transform:uppercase;" />
          <span id="lst-side-badge" style="padding:2px 8px;border-radius:4px;font-weight:700;font-size:11px;background:#1e293b;color:#94a3b8;">CHỜ SL</span>
        </div>
        <label style="display:flex;align-items:center;gap:4px;font-size:11px;color:#94a3b8;cursor:pointer;" title="Tự động lấy số liệu từ chỉ báo Long/Short Tracker trên biểu đồ">
          <input id="lst-autosync" type="checkbox" checked style="accent-color:#fcd535;" />
          <span>Auto Sync</span>
        </label>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px;">
        <div>
          <label style="display:block;font-size:10px;color:#fb923c;margin-bottom:2px;font-weight:600;">Giá Entry</label>
          <input id="lst-entry" type="number" step="any" placeholder="Entry" style="width:100%;box-sizing:border-box;background:#0b0e14;border:1px solid #f9731666;border-radius:4px;color:#fdba74;font-weight:700;font-size:12px;padding:4px 6px;" />
        </div>
        <div>
          <label style="display:block;font-size:10px;color:#f43f5e;margin-bottom:2px;font-weight:600;">Stop Loss (SL Trigger)</label>
          <input id="lst-sl" type="number" step="any" placeholder="Stop Loss" style="width:100%;box-sizing:border-box;background:#0b0e14;border:1px solid #f43f5e66;border-radius:4px;color:#fda4af;font-weight:700;font-size:12px;padding:4px 6px;" />
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:6px;">
        <div>
          <label style="display:block;font-size:10px;color:#14b8a6;margin-bottom:2px;font-weight:600;">Take Profit (TP)</label>
          <input id="lst-tp" type="number" step="any" placeholder="Take Profit" style="width:100%;box-sizing:border-box;background:#0b0e14;border:1px solid #14b8a666;border-radius:4px;color:#5eead4;font-weight:700;font-size:12px;padding:4px 6px;" />
        </div>
        <div>
          <label style="display:block;font-size:10px;color:#c084fc;margin-bottom:2px;font-weight:600;">Volume (Coin)</label>
          <input id="lst-vol" type="number" step="any" placeholder="Auto" style="width:100%;box-sizing:border-box;background:#0b0e14;border:1px solid #a855f766;border-radius:4px;color:#d8b4fe;font-weight:700;font-size:12px;padding:4px 6px;" />
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
        <div>
          <label style="display:block;font-size:10px;color:#94a3b8;margin-bottom:2px;">% Rủi ro (Risk %)</label>
          <input id="lst-risk-pct" type="number" step="0.1" value="1.0" style="width:100%;box-sizing:border-box;background:#0b0e14;border:1px solid #334155;border-radius:4px;color:#fff;font-size:11px;padding:3px 6px;" />
        </div>
        <div>
          <label style="display:block;font-size:10px;color:#94a3b8;margin-bottom:2px;">Hệ số R:R</label>
          <input id="lst-rr" type="number" step="0.1" value="2.0" style="width:100%;box-sizing:border-box;background:#0b0e14;border:1px solid #334155;border-radius:4px;color:#fff;font-size:11px;padding:3px 6px;" />
        </div>
      </div>

      <!-- Chế độ Stop-Limit Chốt Hòa (0.04% phí) -->
      <div style="background:#0b0e14;border:1px solid #fcd53555;border-radius:6px;padding:6px 8px;margin-bottom:6px;">
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <label style="display:flex;align-items:center;gap:5px;font-size:11px;font-weight:700;color:#fcd535;cursor:pointer;" title="Khi giá chạm SL -> Tự động hủy TP và đặt lệnh Limit Chốt Hòa (cộng 0.04% phí 2 chiều)">
            <input id="lst-stoplimit-be" type="checkbox" checked style="accent-color:#fcd535;" />
            <span>🛡️ Chạm SL → Đặt Limit Chốt Hòa</span>
          </label>
          <span style="font-size:10px;color:#94a3b8;">Phí 0.04%</span>
        </div>
        <div id="lst-be-preview" style="font-size:10.5px;color:#cbd5e1;margin-top:2px;padding-left:18px;">
          Giá Chốt Hòa (BE): <b style="color:#fcd535;">--</b>
        </div>
      </div>

      <!-- Mode Mạo Hiểm: Vol = (TK / 3) * 25 + SL cứng 4% (Mặc định KHÔNG chọn) -->
      <div id="lst-highrisk-box" style="background:#0b0e14;border:1px solid #334155;border-radius:6px;padding:6px 8px;margin-bottom:9px;">
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <label style="display:flex;align-items:center;gap:5px;font-size:11px;font-weight:700;color:#f87171;cursor:pointer;" title="Mode Mạo Hiểm: Volume = (Tài khoản / 3) × 25. Chạm SL thường vẫn đặt lệnh hòa, rơi tiếp chạm SL cứng 4% sẽ đóng lệnh!">
            <input id="lst-high-risk" type="checkbox" style="accent-color:#f43f5e;" />
            <span>🔥 Mode Mạo Hiểm (TK/3 × 25)</span>
          </label>
          <span style="font-size:10px;color:#fda4af;">SL Cứng 4%</span>
        </div>
        <div id="lst-highrisk-preview" style="display:none;font-size:10.5px;color:#cbd5e1;margin-top:3px;padding-left:18px;line-height:1.4;">
          Vol USD: <b style="color:#c084fc;">--</b> | SL Cứng 4%: <b style="color:#f43f5e;">--</b>
        </div>
      </div>

      <div style="display:flex;gap:6px;">
        <button id="lst-btn-limit" style="flex:2;padding:8px 6px;border:none;border-radius:6px;background:linear-gradient(90deg,#0d9488,#4f46e5);color:#fff;font-weight:700;font-size:11.5px;cursor:pointer;box-shadow:0 4px 12px rgba(20,184,166,0.3);">
          ⚡ ĐẶT LỆNH LIMIT (Alt+B)
        </button>
        <button id="lst-btn-market" title="Vào lệnh Market ngay lập tức kèm SL & TP (Alt+M)" style="flex:1;padding:8px 4px;border:1px solid #f59e0b66;border-radius:6px;background:#f59e0b22;color:#fcd34d;font-weight:700;font-size:11px;cursor:pointer;">
          🔥 MARKET
        </button>
      </div>

      <div id="lst-status-msg" style="margin-top:7px;font-size:11px;color:#94a3b8;text-align:center;min-height:15px;">
        Kéo Entry & SL trên Chart rồi bấm <b>Alt + B</b>
      </div>
    </div>
  `;

  document.body.appendChild(widget);

  const header = document.getElementById("lst-header");
  let isDragging = false, startX = 0, startY = 0, origLeft = 60, origBottom = 42;
  header.addEventListener("mousedown", (e) => {
    if (e.target.tagName === "BUTTON" || e.target.tagName === "A") return;
    isDragging = true;
    startX = e.clientX;
    startY = e.clientY;
    const rect = widget.getBoundingClientRect();
    origLeft = rect.left;
    origBottom = window.innerHeight - rect.bottom;
  });
  window.addEventListener("mousemove", (e) => {
    if (!isDragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    const maxLeft = Math.max(8, window.innerWidth - widget.offsetWidth - 8);
    const maxBottom = Math.max(8, window.innerHeight - widget.offsetHeight - 8);
    widget.style.left = Math.min(maxLeft, Math.max(8, origLeft + dx)) + "px";
    widget.style.bottom = Math.min(maxBottom, Math.max(8, origBottom - dy)) + "px";
  });
  window.addEventListener("mouseup", () => { isDragging = false; });

  document.getElementById("lst-min-btn").addEventListener("click", () => {
    isMinimized = !isMinimized;
    document.getElementById("lst-body").style.display = isMinimized ? "none" : "block";
    document.getElementById("lst-min-btn").textContent = isMinimized ? "+" : "−";
  });

  document.getElementById("lst-autosync").addEventListener("change", (e) => {
    autoSyncEnabled = e.target.checked;
    if (autoSyncEnabled) syncNow(true);
  });

  document.getElementById("lst-sync-now").addEventListener("click", () => {
    autoSyncEnabled = true;
    document.getElementById("lst-autosync").checked = true;
    syncNow(true);
  });

  document.getElementById("lst-high-risk").addEventListener("change", () => {
    const isHR = document.getElementById("lst-high-risk").checked;
    const hrBox = document.getElementById("lst-highrisk-box");
    const hrPrev = document.getElementById("lst-highrisk-preview");
    hrBox.style.borderColor = isHR ? "#f43f5e" : "#334155";
    hrPrev.style.display = isHR ? "block" : "none";
    if (isHR) {
      document.getElementById("lst-stoplimit-be").checked = true;
    }
    updateSideBadge();
  });

  function updateSideBadge() {
    const entry = parseFloat(document.getElementById("lst-entry").value) || 0;
    const sl = parseFloat(document.getElementById("lst-sl").value) || 0;
    const rr = parseFloat(document.getElementById("lst-rr").value) || 2.0;
    const riskPct = parseFloat(document.getElementById("lst-risk-pct").value) || 1.0;
    const isHR = document.getElementById("lst-high-risk").checked;
    const badge = document.getElementById("lst-side-badge");
    const bePreview = document.getElementById("lst-be-preview");
    const hrPreview = document.getElementById("lst-highrisk-preview");
    const effectiveBalance = botAccountBalance > 0 ? botAccountBalance : detectedAccountBalance;

    if (entry > 0 && sl > 0 && entry !== sl) {
      const isLong = sl < entry;
      const dist = Math.abs(entry - sl);
      badge.textContent = isLong ? "🟢 LONG" : "🔴 SHORT";
      badge.style.background = isLong ? "rgba(20,184,166,0.2)" : "rgba(244,63,94,0.2)";
      badge.style.color = isLong ? "#5eead4" : "#fda4af";

      const bePrice = isLong ? entry * 1.0004 : entry * 0.9996;
      bePreview.innerHTML = `Giá Chốt Hòa (BE): <b style="color:#fcd535;">${Number(bePrice.toPrecision(7))}</b> <span style="color:#64748b;">(Hủy TP khi chạm ${sl})</span>`;

      if (isHR) {
        const notionalUsd = (effectiveBalance / 3.0) * 25.0;
        const hrCoinVol = notionalUsd / entry;
        const hardSl = isLong ? entry * 0.96 : entry * 1.04;
        document.getElementById("lst-vol").value = Number(hrCoinVol.toPrecision(5));
        hrPreview.innerHTML = `Vol: <b style="color:#c084fc;">$${notionalUsd.toLocaleString("en-US", { maximumFractionDigits: 0 })}</b> (TK $${effectiveBalance.toLocaleString("en-US", { maximumFractionDigits: 0 })})<br/>🛑 SL Cứng 4%: <b style="color:#f43f5e;">${Number(hardSl.toPrecision(7))}</b>`;
      } else if (botUseAccountBalance && botAccountBalance > 0 && dist > 0) {
        const riskUsd = botAccountBalance * (riskPct / 100.0);
        const calcVol = riskUsd / dist;
        document.getElementById("lst-vol").value = Number(calcVol.toPrecision(4));
      }

      if (!autoSyncEnabled) {
        const tp = isLong ? entry + dist * rr : entry - dist * rr;
        document.getElementById("lst-tp").value = Number(tp.toPrecision(7));
      }
    } else {
      badge.textContent = "CHỜ SL";
      badge.style.background = "#1e293b";
      badge.style.color = "#94a3b8";
      bePreview.innerHTML = `Giá Chốt Hòa (BE): <b style="color:#fcd535;">--</b>`;
    }
  }

  ["lst-entry", "lst-sl", "lst-rr", "lst-risk-pct"].forEach((id) => {
    document.getElementById(id).addEventListener("input", () => {
      autoSyncEnabled = false;
      document.getElementById("lst-autosync").checked = false;
      updateSideBadge();
    });
  });

  function syncNow(showFeedback = false) {
    const sym = detectTradingViewSymbol();
    if (sym) document.getElementById("lst-symbol").value = sym;

    const data = readIndicatorValuesFromLegend();
    const statusEl = document.getElementById("lst-status-msg");
    const isHR = document.getElementById("lst-high-risk").checked;

    if (data && data.entry > 0 && data.sl > 0) {
      if (botAccountBalance <= 0 && data.risk_usd > 0 && data.risk_pct > 0) {
        detectedAccountBalance = data.risk_usd / (data.risk_pct / 100.0);
      }
      document.getElementById("lst-entry").value = data.entry;
      document.getElementById("lst-sl").value = data.sl;
      if (data.tp > 0) document.getElementById("lst-tp").value = data.tp;
      if (!isHR && !(botUseAccountBalance && botAccountBalance > 0) && data.volume > 0) {
        document.getElementById("lst-vol").value = data.volume;
      }
      if (data.risk_pct > 0) document.getElementById("lst-risk-pct").value = data.risk_pct;
      if (data.rr > 0) document.getElementById("lst-rr").value = data.rr;
      updateSideBadge();
      if (showFeedback) {
        const balHint = botAccountBalance > 0 ? ` | Ví: $${botAccountBalance.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "";
        statusEl.innerHTML = `<span style="color:#10b981;">✅ Đã đồng bộ: Entry ${data.entry} | SL ${data.sl}${balHint}</span>`;
      }
    } else if (showFeedback) {
      statusEl.innerHTML = `<span style="color:#f59e0b;">⚠️ Hãy bật hiển thị 'Values in status line' trên TradingView</span>`;
    }
  }

  setInterval(() => {
    if (!autoSyncEnabled) return;
    syncNow(false);
  }, 400);

  syncBotHealth();
  setInterval(syncBotHealth, 5000);

  function sendOrderToBot(orderType = "LIMIT") {
    if (autoSyncEnabled) syncNow(false);

    const symbol = document.getElementById("lst-symbol").value.trim().toUpperCase() || detectTradingViewSymbol();
    const entry = parseFloat(document.getElementById("lst-entry").value) || 0;
    const sl = parseFloat(document.getElementById("lst-sl").value) || 0;
    const tp = parseFloat(document.getElementById("lst-tp").value) || 0;
    const volume = parseFloat(document.getElementById("lst-vol").value) || 0;
    const risk_pct = parseFloat(document.getElementById("lst-risk-pct").value) || 1.0;
    const rr = parseFloat(document.getElementById("lst-rr").value) || 2.0;
    const useStopLimitBE = document.getElementById("lst-stoplimit-be").checked;
    const highRiskMode = document.getElementById("lst-high-risk").checked;
    const statusEl = document.getElementById("lst-status-msg");

    if (sl <= 0 || sl === entry) {
      statusEl.innerHTML = `<span style="color:#f43f5e;font-weight:700;">⚠️ Chưa có giá Entry & SL hợp lệ!</span>`;
      return;
    }

    statusEl.innerHTML = `<span style="color:#38bdf8;">⏳ Đang gửi lệnh ${orderType} sang Bot...</span>`;
    const payload = {
      symbol,
      order_type: orderType,
      entry,
      sl,
      tp,
      volume,
      risk_pct,
      rr,
      sl_mode: (useStopLimitBE || highRiskMode) ? "STOP_LIMIT_BE" : "STOP_MARKET",
      be_fee_pct: 0.04,
      high_risk_mode: highRiskMode,
      hard_sl_pct: 4.0,
      source: highRiskMode ? "TradingView (🔥 Mạo Hiểm)" : "TradingView (Alt+B)"
    };
    if (botAccountBalance <= 0 && detectedAccountBalance > 0) {
      payload.account_balance = detectedAccountBalance;
    }

    if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ type: "PLACE_ORDER", botUrl: BOT_URL, payload }, (res) => {
        if (res && res.ok && res.data && res.data.trade) {
          const t = res.data.trade;
          const extra = t.high_risk_mode ? ` | SL Cứng: ${t.hard_sl}` : ` | Vol: ${t.quantity} ($${t.notional_usd})`;
          statusEl.innerHTML = `<span style="color:#10b981;font-weight:700;">✅ Đã đặt ${t.side} @ ${t.entry}${extra}</span>`;
        } else {
          statusEl.innerHTML = `<span style="color:#f43f5e;">❌ ${res ? res.error : "Lỗi kết nối Bot"}</span>`;
        }
      });
    } else {
      fetch(`${BOT_URL}/api/orders/place`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      })
        .then(async (r) => {
          const d = await r.json();
          if (!r.ok) throw new Error(d.detail || "Lỗi đặt lệnh");
          const t = d.trade;
          const extra = t.high_risk_mode ? ` | SL Cứng: ${t.hard_sl}` : ` | Vol: ${t.quantity} ($${t.notional_usd})`;
          statusEl.innerHTML = `<span style="color:#10b981;font-weight:700;">✅ Đã đặt ${t.side} @ ${t.entry}${extra}</span>`;
        })
        .catch((err) => {
          statusEl.innerHTML = `<span style="color:#f43f5e;">❌ ${err.message}</span>`;
        });
    }
  }

  document.getElementById("lst-btn-limit").addEventListener("click", () => sendOrderToBot("LIMIT"));
  document.getElementById("lst-btn-market").addEventListener("click", () => sendOrderToBot("MARKET"));

  window.addEventListener("keydown", (e) => {
    if (e.altKey && (e.key === "b" || e.key === "B")) {
      e.preventDefault();
      sendOrderToBot("LIMIT");
    } else if (e.altKey && (e.key === "m" || e.key === "M")) {
      e.preventDefault();
      sendOrderToBot("MARKET");
    }
  });

  syncNow(false);
})();
