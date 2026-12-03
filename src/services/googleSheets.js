// Google Sheets 2-Way Live Synchronization Engine for Bondtex MES
// Google Sheet via Google Apps Script is the Single Source of Truth.

export const GOOGLE_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbytOsGk_gadAKUMcbprLuY0Fmf2AwXR-4zkY-yKH4gdcDES2mKrViJHRyPcSzhFq43IpQ/exec';

export const SHEET_TABS = {
  ORDERS: 'Orders',
  HOURLY_LOGS: 'Hourly_Logs',
  DELIVERIES: 'Deliveries',
  MACHINES: 'Machines',
  INVENTORY: 'Inventory',
};

/**
 * Normalizes a date cell returned from Google Sheets (which serializes sheet Date objects
 * in UTC midnight for Asia/Colombo +05:30, e.g. "2026-11-22T18:30:00.000Z" -> "2026-11-23").
 */
export function normalizeSheetDate(val, fallback = '') {
  if (val === null || val === undefined || val === '') return fallback;
  const s = String(val).trim();
  if (!s) return fallback;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Colombo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(d);
    } catch {
      return s.slice(0, 10);
    }
  }
  return s.slice(0, 10);
}

/**
 * Formats an ISO timestamp into HH:MM AM/PM display time in local/Colombo timezone.
 */
function formatDisplayTime(ts, fallback = '') {
  if (!ts) return fallback;
  const d = new Date(ts);
  if (isNaN(d.getTime())) return fallback;
  try {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return fallback;
  }
}

function inferCategoryFromStyle(style = '', fallback = 'Loop') {
  const s = String(style || '').toLowerCase();
  if (s.includes('loop')) return 'Loop';
  if (s.includes('strap') || s.includes('webbing')) return 'Strap';
  if (s.includes('t-shirt') || s.includes('shirt') || s.includes('knit')) return 'T-shirt';
  if (s.includes('trim') || s.includes('other')) return 'Other';
  return fallback || 'Loop';
}

// =========================================================================
// ROW SERIALIZERS (App Model -> Google Sheet Tab Schema)
// =========================================================================

export function toSheetOrder(o) {
  return {
    Order_ID: String(o.id || '').trim(),
    PO_Number: String(o.poNumber || '').trim(),
    Style: String(o.style || '').trim(),
    Colour: String(o.colour || '').trim(),
    Size: String(o.size ?? '').trim(),
    Order_Qty: Number(o.orderQty) || 0,
    Floor_Qty: Number(o.floorProductionQty) || 0,
    Production_Qty: Number(o.productionQty) || 0,
    Delivery_Qty: Number(o.deliveryQty) || 0,
    Balance_Qty: Number(o.balanceQty) || 0,
    Status: String(o.status || 'Scheduled').trim(),
    Updated_At: String(o.updatedAt || new Date().toISOString()),
  };
}

export function fromSheetOrder(row, existingLocal = null) {
  const id = String(row.Order_ID || '').trim();
  const poNumber = String(row.PO_Number || '').trim();
  const style = String(row.Style || existingLocal?.style || 'Loop Elastic Band').trim();
  const colour = String(row.Colour || existingLocal?.colour || '').trim();
  const size = String(row.Size ?? existingLocal?.size ?? '').trim();
  const orderQty = Number(row.Order_Qty) || 0;
  const floorProductionQty = Number(row.Floor_Qty) || 0;
  const productionQty = Number(row.Production_Qty) || 0;
  const deliveryQty = Number(row.Delivery_Qty) || 0;
  const balanceQty =
    row.Balance_Qty !== '' && row.Balance_Qty !== undefined && row.Balance_Qty !== null
      ? Number(row.Balance_Qty) || 0
      : Math.max(0, orderQty - deliveryQty);

  const styleCode =
    existingLocal?.styleCode ||
    (style.includes(' - ') ? style.split(' - ').pop().trim() : 'LP-54A2');

  return {
    ...(existingLocal || {}),
    id: id || existingLocal?.id || `ORD-${poNumber}-${size}`,
    poNumber,
    rmMaterial: existingLocal?.rmMaterial || '200150259454A2',
    colour,
    size,
    category: existingLocal?.category || inferCategoryFromStyle(style),
    style,
    styleCode,
    barcode: `BTX-${poNumber}-${size}`,
    orderQty,
    floorProductionQty,
    productionQty,
    deliveryQty,
    balanceQty,
    deliveryBalanceQty: balanceQty,
    status: String(row.Status || 'Scheduled').trim(),
    priority: existingLocal?.priority || 'Normal',
    dailyLogs: Array.isArray(existingLocal?.dailyLogs) ? existingLocal.dailyLogs : [],
    startDate: existingLocal?.startDate || '2026-11-19',
    targetDate: existingLocal?.targetDate || '2026-12-03',
    createdAt: existingLocal?.createdAt || '2026-11-19T03:29:40.693Z',
    updatedAt: row.Updated_At ? String(row.Updated_At) : existingLocal?.updatedAt || '',
  };
}

export function toSheetHourlyLog(l) {
  const dateStr = normalizeSheetDate(l.date || l.timestamp) || new Date().toISOString().slice(0, 10);
  const rawQty = l.rawQty !== undefined && l.rawQty !== null && l.rawQty !== '' ? Number(l.rawQty) : Number(l.qty) || 0;
  const outQty = Number(l.qty) || 0;
  return {
    Log_ID: String(l.id || `LOG-${Date.now()}`).trim(),
    Date: dateStr,
    Shift: String(l.shift || 'Day Shift').trim(),
    Time_Slot: String(l.timeSlot || '').trim(),
    Machine_ID: String(l.machineId || l.machineCode || '').trim(),
    Machine_Name: String(l.machineName || '').trim(),
    Operator: String(l.operatorName || l.operator || '').trim(),
    Style: String(l.style || '').trim(),
    Colour: String(l.colour || '').trim(),
    Size: String(l.size ?? '').trim(),
    Input_Units: rawQty,
    Output_Qty: outQty,
    Unit: String(l.unit || 'pcs').trim(),
    Notes: String(l.notes || '').trim(),
    Timestamp: String(l.timestamp || new Date().toISOString()),
  };
}

export function fromSheetHourlyLog(row, ordersList = [], machinesList = [], existingLocal = null) {
  const date = normalizeSheetDate(row.Date || row.Timestamp) || new Date().toISOString().slice(0, 10);
  const timestamp = row.Timestamp ? String(row.Timestamp).trim() : `${date}T08:00:00.000Z`;
  const machineId = String(row.Machine_ID || '').trim();
  const machineName = String(row.Machine_Name || '').trim();
  const style = String(row.Style || '').trim();
  const colour = String(row.Colour || '').trim();
  const size = String(row.Size ?? '').trim();
  const operator = String(row.Operator || '').trim() || 'Floor Worker';
  const qty = Number(row.Output_Qty) || 0;
  const rawQty = row.Input_Units !== '' && row.Input_Units !== undefined ? Number(row.Input_Units) || qty : qty;
  const id = String(row.Log_ID || '').trim() || `SHEET-LOG-${date}-${machineId}-${size}-${qty}-${operator}`.replace(/\s+/g, '_');

  const matchedMachine = (machinesList || []).find(
    (m) =>
      (m.code && m.code.toLowerCase() === machineId.toLowerCase()) ||
      (m.id && m.id.toLowerCase() === machineId.toLowerCase()) ||
      (m.name && machineName && m.name.toLowerCase() === machineName.toLowerCase())
  );

  const colourLower = colour.toLowerCase();
  const styleLower = style.toLowerCase();
  const matchedOrder = (ordersList || []).find((o) => {
    if (String(o.size ?? '').trim() !== size) return false;
    const oCol = (o.colour || '').toLowerCase().trim();
    const oSty = (o.style || '').toLowerCase().trim();
    if (colourLower && oCol && (oCol === colourLower || oCol.includes(colourLower) || colourLower.includes(oCol))) return true;
    if (styleLower && oSty && oSty === styleLower) return true;
    return false;
  });

  const multiplier = rawQty > 0 && qty !== rawQty ? Math.round((qty / rawQty) * 100) / 100 : 1;

  return {
    ...(existingLocal || {}),
    id,
    date,
    timestamp,
    time: existingLocal?.time || formatDisplayTime(timestamp, '08:00 AM'),
    timeSlot: String(row.Time_Slot || '').trim(),
    shift: String(row.Shift || 'Day Shift').trim(),
    category: existingLocal?.category || matchedMachine?.category || inferCategoryFromStyle(style, 'Loop'),
    machineId: matchedMachine?.code || matchedMachine?.id || machineId,
    machineName: machineName || matchedMachine?.name || machineId,
    operator,
    operatorName: operator,
    style: style || matchedOrder?.style || 'Loop Elastic Band',
    colour: colour || matchedOrder?.colour || '',
    size,
    poNumber: existingLocal?.poNumber || matchedOrder?.poNumber || '',
    rawQty,
    qty,
    multiplier,
    unit: String(row.Unit || matchedMachine?.unit || 'pcs').trim(),
    notes: String(row.Notes || '').trim(),
    rejectReason: existingLocal?.rejectReason || '',
    downtimeReason: existingLocal?.downtimeReason || '',
  };
}

export function toSheetDelivery(l, ordersList = []) {
  const dateStr = normalizeSheetDate(l.date || l.timestamp) || new Date().toISOString().slice(0, 10);
  const po = String(l.poNumber || '').trim();
  const sz = String(l.size ?? '').trim();
  const col = String(l.colour || '').trim();
  const matchedOrder = (ordersList || []).find(
    (o) =>
      (po && String(o.poNumber).trim() === po && (!sz || String(o.size).trim() === sz)) ||
      (col && (o.colour || '').toLowerCase() === col.toLowerCase() && String(o.size).trim() === sz)
  );

  let challanTag = '';
  const type = l.type || 'Delivery';
  const sub = l.subCategory || (type === 'Received' ? 'Received' : 'Permanent');
  const handler = l.handlerName || 'Floor Dispatcher';
  if (type === 'Received') {
    challanTag = `Received | ${l.outsourcePartner || 'Supplier'} | ${handler}`;
  } else if (sub === 'Outsource') {
    challanTag = `Outsource | ${l.outsourcePartner || 'Saroja'} | ${handler}`;
  } else {
    challanTag = `Permanent | ${handler}`;
  }

  return {
    Delivery_ID: String(l.id || `DLR-${Date.now()}`).trim(),
    Date: dateStr,
    PO_Number: po,
    Style: String(l.style || matchedOrder?.style || 'Loop Elastic Band').trim(),
    Colour: col,
    Size: sz,
    Delivered_Qty: Number(l.qty) || 0,
    Challan_No: challanTag,
    Notes: String(l.notes || '').trim(),
    Timestamp: String(l.timestamp || new Date().toISOString()),
  };
}

export function fromSheetDelivery(row, ordersList = [], existingLocal = null) {
  const date = normalizeSheetDate(row.Date || row.Timestamp) || new Date().toISOString().slice(0, 10);
  const timestamp = row.Timestamp ? String(row.Timestamp).trim() : `${date}T08:00:00.000Z`;
  const poNumber = String(row.PO_Number || '').trim();
  const colour = String(row.Colour || '').trim();
  const size = String(row.Size ?? '').trim();
  const qty = Number(row.Delivered_Qty) || 0;
  const id = String(row.Delivery_ID || '').trim() || `SHEET-DLR-${date}-${poNumber}-${size}-${qty}`.replace(/\s+/g, '_');
  const challanRaw = String(row.Challan_No || '').trim();
  const notes = String(row.Notes || '').trim();

  let type = 'Delivery';
  let subCategory = 'Permanent';
  let outsourcePartner = null;
  let handlerName = 'Floor Dispatcher';

  if (challanRaw) {
    const parts = challanRaw.split('|').map((p) => p.trim());
    const head = (parts[0] || '').toLowerCase();
    if (head === 'received') {
      type = 'Received';
      subCategory = 'Received';
      outsourcePartner = parts[1] || 'Supplier';
      handlerName = parts[2] || 'Floor Dispatcher';
    } else if (head === 'outsource') {
      type = 'Delivery';
      subCategory = 'Outsource';
      outsourcePartner = parts[1] || 'Saroja';
      handlerName = parts[2] || 'Floor Dispatcher';
    } else if (head === 'permanent') {
      type = 'Delivery';
      subCategory = 'Permanent';
      handlerName = parts[1] || 'Floor Dispatcher';
    } else {
      // Manual sheet entry with custom Challan_No
      handlerName = challanRaw;
    }
  } else if (existingLocal) {
    type = existingLocal.type || 'Delivery';
    subCategory = existingLocal.subCategory || 'Permanent';
    outsourcePartner = existingLocal.outsourcePartner || null;
    handlerName = existingLocal.handlerName || 'Floor Dispatcher';
  }

  const matchedOrder = (ordersList || []).find(
    (o) =>
      (poNumber && String(o.poNumber).trim() === poNumber && (!size || String(o.size).trim() === size)) ||
      (colour && (o.colour || '').toLowerCase() === colour.toLowerCase() && String(o.size).trim() === size)
  );

  return {
    ...(existingLocal || {}),
    id,
    date,
    timestamp,
    type,
    subCategory,
    outsourcePartner,
    handlerName,
    poNumber: poNumber || matchedOrder?.poNumber || '',
    style: String(row.Style || matchedOrder?.style || 'Loop Elastic Band').trim(),
    colour: colour || matchedOrder?.colour || '',
    size,
    qty,
    notes,
    dayTargetDeduction: subCategory === 'Outsource' ? qty : 0,
    balanceDeduction: type === 'Delivery' && subCategory === 'Permanent' ? qty : 0,
    calculationEffect:
      existingLocal?.calculationEffect ||
      (subCategory === 'Outsource'
        ? `Deducted ${qty.toLocaleString()} pcs from Day's Target (${outsourcePartner || 'Outsource'})`
        : type === 'Received'
        ? `Received ${qty.toLocaleString()} pcs into warehouse from ${outsourcePartner || 'Partner'}`
        : `Deducted ${qty.toLocaleString()} pcs from Floor Production & Order Balance`),
  };
}

export function toSheetMachine(m) {
  return {
    Machine_ID: String(m.code || m.id || '').trim(),
    Name: String(m.name || '').trim(),
    Category: String(m.category || 'Loop').trim(),
    Unit: String(m.unit || 'pcs').trim(),
    Daily_Target: Number(m.dailyTargetQty) || 0,
    Assigned_POs: Array.isArray(m.assignedPos) ? m.assignedPos.join(', ') : String(m.assignedPos || '').trim(),
    Status: String(m.status || 'Active').trim(),
  };
}

export function fromSheetMachine(row, existingLocal = null, fallbackSeed = null) {
  const base = existingLocal || fallbackSeed || {};
  const id = String(row.Machine_ID || base.code || base.id || '').trim();
  const assignedPosRaw = String(row.Assigned_POs || '').trim();
  const assignedPos = assignedPosRaw
    ? assignedPosRaw.split(',').map((s) => s.trim()).filter(Boolean)
    : base.assignedPos || [];

  return {
    ...base,
    id,
    code: id,
    name: String(row.Name || base.name || id).trim(),
    category: String(row.Category || base.category || 'Loop').trim(),
    unit: String(row.Unit || base.unit || 'pcs').trim(),
    dailyTargetQty: Number(row.Daily_Target) || base.dailyTargetQty || 2600,
    assignedPos,
    status: String(row.Status || base.status || 'Active').trim(),
    qrPayload: base.qrPayload || id,
    todayLogs: Array.isArray(base.todayLogs) ? base.todayLogs : [],
  };
}

export function toSheetInventory(item) {
  return {
    Item_ID: String(item.id || '').trim(),
    Material_Code: String(item.code || '').trim(),
    Colour: String(item.colour || item.name || '').trim(),
    Stock_Qty: Number(item.currentStock) || 0,
    Unit: String(item.unit || 'Units').trim(),
    Updated_At: String(item.lastUpdated || new Date().toISOString()),
  };
}

export function fromSheetInventory(row, existingLocal = null, fallbackSeed = null) {
  const base = existingLocal || fallbackSeed || {};
  const id = String(row.Item_ID || base.id || '').trim();
  const code = String(row.Material_Code || base.code || '').trim();
  const colourOrName = String(row.Colour || '').trim();

  return {
    ...base,
    id,
    code,
    name: base.name || colourOrName || code || 'Raw Material',
    colour: colourOrName || base.colour || '',
    category: base.category || 'Other',
    currentStock: Number(row.Stock_Qty) || 0,
    unit: String(row.Unit || base.unit || 'Units').trim(),
    reorderLevel: base.reorderLevel !== undefined ? base.reorderLevel : 100,
    location: base.location || 'Warehouse Main Bay',
    supplier: base.supplier || 'Bondtex Store Supplier',
    notes: base.notes || '',
    lastUpdated: row.Updated_At ? String(row.Updated_At) : base.lastUpdated || new Date().toISOString(),
  };
}

// =========================================================================
// HTTP CLIENT & LIVE POLLING ENGINE
// =========================================================================

async function postSheet(payload) {
  const res = await fetch(GOOGLE_SCRIPT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
    redirect: 'follow',
  });
  const text = await res.text();
  try {
    const parsed = JSON.parse(text);
    if (parsed?.status === 'error') {
      console.warn('[GoogleSheets POST Error]', payload.tab, payload.action, parsed.message);
      return { success: false, ...parsed };
    }
    return { success: true, ...parsed };
  } catch {
    return { success: res.ok, raw: text };
  }
}

export const googleSheets = {
  async pullAllTabs() {
    try {
      const url = `${GOOGLE_SCRIPT_URL}?_t=${Date.now()}&_r=${Math.random().toString(36).slice(2, 7)}`;
      const res = await fetch(url, {
        cache: 'no-store',
        redirect: 'follow',
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data || typeof data !== 'object') return null;
      return {
        Orders: Array.isArray(data.Orders) ? data.Orders : [],
        Hourly_Logs: Array.isArray(data.Hourly_Logs) ? data.Hourly_Logs : [],
        Deliveries: Array.isArray(data.Deliveries) ? data.Deliveries : [],
        Machines: Array.isArray(data.Machines) ? data.Machines : [],
        Inventory: Array.isArray(data.Inventory) ? data.Inventory : [],
        lastSynced: data.lastSynced || new Date().toISOString(),
      };
    } catch (err) {
      console.warn('[GoogleSheets GET] Offline or fetch error:', err?.message);
      return null;
    }
  },

  async bulkSyncTab(tab, rows) {
    try {
      return await postSheet({
        tab,
        action: 'bulkSync',
        rows: Array.isArray(rows) ? rows : [],
      });
    } catch (err) {
      console.warn(`[GoogleSheets bulkSync ${tab}] failed:`, err?.message);
      return { success: false, error: err?.message };
    }
  },

  async appendRow(tab, data) {
    try {
      return await postSheet({
        tab,
        action: 'append',
        data,
      });
    } catch (err) {
      console.warn(`[GoogleSheets append ${tab}] failed:`, err?.message);
      return { success: false, error: err?.message };
    }
  },

  async updateRow(tab, id, data) {
    try {
      return await postSheet({
        tab,
        action: 'update',
        id: String(id),
        data,
      });
    } catch (err) {
      console.warn(`[GoogleSheets update ${tab}] failed:`, err?.message);
      return { success: false, error: err?.message };
    }
  },

  async deleteRow(tab, id) {
    try {
      return await postSheet({
        tab,
        action: 'delete',
        id: String(id),
      });
    } catch (err) {
      console.warn(`[GoogleSheets delete ${tab}] failed:`, err?.message);
      return { success: false, error: err?.message };
    }
  },

  /**
   * 5-second live polling engine for 2-way Google Sheet -> Web App sync.
   * Also syncs immediately on window focus, pageshow, or visibility return.
   */
  listenToChanges(onUpdate, intervalMs = 5000) {
    if (typeof window === 'undefined') return () => {};

    let stopped = false;
    let isPullInProgress = false;
    let lastDigest = '';

    const computeDigest = (sheetData) => {
      if (!sheetData) return '';
      return JSON.stringify({
        o: sheetData.Orders,
        h: sheetData.Hourly_Logs,
        d: sheetData.Deliveries,
        m: sheetData.Machines,
        i: sheetData.Inventory,
      });
    };

    const runPoll = async () => {
      if (stopped || isPullInProgress) return;
      isPullInProgress = true;
      try {
        const sheetData = await googleSheets.pullAllTabs();
        if (!sheetData) return;
        const digest = computeDigest(sheetData);
        if (digest && digest === lastDigest) return;
        lastDigest = digest;
        onUpdate(sheetData);
      } catch {
        // offline - ignore
      } finally {
        isPullInProgress = false;
      }
    };

    const pollInterval = setInterval(runPoll, intervalMs);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        runPoll();
      }
    };

    window.addEventListener('focus', runPoll);
    window.addEventListener('pageshow', runPoll);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      stopped = true;
      clearInterval(pollInterval);
      window.removeEventListener('focus', runPoll);
      window.removeEventListener('pageshow', runPoll);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  },
};

export default googleSheets;
