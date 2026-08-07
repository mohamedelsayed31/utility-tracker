import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { supabase, hasSupabase } from './lib/supabase';
import { seedUtilityRows, seedGasRows } from './data/seedData';
import './styles.css';

const STORAGE_KEYS = {
  utility: 'utility_tracker_rows_v3',
  gas: 'utility_tracker_gas_v3',
};

function makeId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function normalizeDigits(value = '') {
  return String(value)
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
}

function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const cleaned = normalizeDigits(value).replace(/,/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function extractCharge(note) {
  if (!note) return 0;
  const text = normalizeDigits(note);
  const match = text.match(/(?:شحن|charge)\s*[:\-]?\s*([0-9]+(?:\.[0-9]+)?)/i);
  return match ? Number(match[1]) : 0;
}

function formatValue(value) {
  if (value === null || value === undefined || value === '' || Number.isNaN(value)) return '';
  return new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(value);
}

function numberOrNull(value) {
  const n = toNumber(value);
  return n === null ? null : n;
}

function textOrNull(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s || null;
}

function dateOrNull(value) {
  return value || null;
}

function calcMoneyConsumption(rows, amountKey, noteKey) {
  const result = {};
  let lastAmount = null;
  let pendingCharge = 0;

  rows.forEach((row) => {
    const amount = toNumber(row[amountKey]);

    if (amount !== null) {
      result[row.id] = lastAmount === null ? null : Math.abs(Number((lastAmount + pendingCharge - amount).toFixed(2)));
      lastAmount = amount;
      pendingCharge = 0;
    } else {
      result[row.id] = null;
    }

    const charge = extractCharge(row[noteKey]);
    if (charge) pendingCharge += charge;
  });

  return result;
}

function enrichRowsWithConsumption(rows, configs, force = false) {
  let enrichedRows = rows.map((row) => ({ ...row }));

  configs.forEach(({ amountKey, noteKey, consumptionKey }) => {
    const calculated = calcMoneyConsumption(enrichedRows, amountKey, noteKey);
    enrichedRows = enrichedRows.map((row) => {
      const currentValue = row[consumptionKey];
      const shouldFill = force || currentValue === undefined || currentValue === null || currentValue === '';
      return {
        ...row,
        [consumptionKey]: shouldFill ? (calculated[row.id] ?? '') : currentValue,
      };
    });
  });

  return enrichedRows;
}

function fillUtilityConsumption(rows, force = false) {
  return enrichRowsWithConsumption(
    rows,
    [
      { amountKey: 'electricity_amount', noteKey: 'electricity_note', consumptionKey: 'electricity_consumption' },
      { amountKey: 'water_amount', noteKey: 'water_note', consumptionKey: 'water_consumption' },
    ],
    force
  );
}

function fillGasConsumption(rows, force = false) {
  return enrichRowsWithConsumption(
    rows,
    [{ amountKey: 'gas_price', noteKey: 'gas_note', consumptionKey: 'gas_consumption' }],
    force
  );
}

function loadSavedRows(key, seed) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : seed;
  } catch {
    return seed;
  }
}

function saveRowsInBrowser(key, rows) {
  localStorage.setItem(key, JSON.stringify(rows));
}

function getLastDate(rows, dateKey) {
  const dates = rows.map((row) => row[dateKey]).filter(Boolean);
  return dates.length ? dates[dates.length - 1] : '—';
}

function StatCard({ title, value, hint }) {
  return (
    <div className="stat-card">
      <span>{title}</span>
      <strong>{value}</strong>
      <small>{hint}</small>
    </div>
  );
}

function SummaryCards({ utilityRows, gasRows }) {
  const utilityReadings = utilityRows.filter((row) => row.reading_date).length;
  const gasReadings = gasRows.filter((row) => row.gas_date).length;

  return (
    <section className="summary-grid" aria-label="ملخص البيانات">
      <StatCard title="الكهرباء والمياه" value={`${utilityReadings} قراءة`} hint={`آخر تاريخ: ${getLastDate(utilityRows, 'reading_date')}`} />
      <StatCard title="الغاز" value={`${gasReadings} قراءة`} hint={`آخر تاريخ: ${getLastDate(gasRows, 'gas_date')}`} />
      <StatCard title="الاستهلاك الشهري" value="قابل للتعديل" hint="تقدر تعدله يدويًا أو تحسبه تلقائيًا" />
    </section>
  );
}

function UtilityTable({ rows, setRows, onDelete }) {
  const electricityConsumption = useMemo(
    () => calcMoneyConsumption(rows, 'electricity_amount', 'electricity_note'),
    [rows]
  );
  const waterConsumption = useMemo(
    () => calcMoneyConsumption(rows, 'water_amount', 'water_note'),
    [rows]
  );

  const updateRow = (id, key, value) => {
    setRows((oldRows) => oldRows.map((row) => (row.id === id ? { ...row, [key]: value } : row)));
  };

  const addRow = () => {
    setRows((oldRows) => [
      ...oldRows,
      {
        id: makeId(),
        reading_date: '',
        electricity_kw: '',
        electricity_amount: '',
        electricity_note: '',
        electricity_consumption: '',
        water_meter: '',
        water_amount: '',
        water_note: '',
        water_consumption: '',
        row_order: oldRows.length + 1,
      },
    ]);
  };

  const addChargeRow = (type) => {
    const chargeValue = window.prompt(type === 'electricity' ? 'قيمة شحن الكهرباء؟' : 'قيمة شحن المياه؟');
    if (!chargeValue) return;
    setRows((oldRows) => [
      ...oldRows,
      {
        id: makeId(),
        reading_date: '',
        electricity_kw: '',
        electricity_amount: '',
        electricity_note: type === 'electricity' ? `شحن ${chargeValue}` : '',
        electricity_consumption: '',
        water_meter: '',
        water_amount: '',
        water_note: type === 'water' ? `شحن ${chargeValue}` : '',
        water_consumption: '',
        row_order: oldRows.length + 1,
      },
    ]);
  };

  const recalculateConsumption = () => {
    const ok = window.confirm('ده هيعيد حساب كل خانات الاستهلاك الشهري للكهرباء والمياه حسب المبلغ والشحن. تكمل؟');
    if (!ok) return;
    setRows((oldRows) => fillUtilityConsumption(oldRows, true));
  };

  return (
    <section className="card">
      <div className="section-head">
        <div>
          <h2>الكهرباء والمياه</h2>
          <p>سجل الرصيد أو المبلغ، والاستهلاك الشهري بالجنيه مثل الشيت. ولو فيه شحن اكتبه في الملاحظات بصيغة: شحن 1500.</p>
        </div>
        <div className="buttons-wrap">
          <button className="secondary" onClick={recalculateConsumption}>حساب الاستهلاك تلقائيًا</button>
          <button className="secondary" onClick={addChargeRow.bind(null, 'electricity')}>+ شحن كهرباء</button>
          <button className="secondary" onClick={addChargeRow.bind(null, 'water')}>+ شحن مياه</button>
          <button onClick={addRow}>+ إضافة قراءة</button>
        </div>
      </div>

      <div className="table-wrap">
        <table className="utility-table">
          <thead>
            <tr className="group-header">
              <th rowSpan="2">تاريخ القراءة</th>
              <th colSpan="4">الكهرباء</th>
              <th colSpan="4">المياه</th>
              <th rowSpan="2">إدارة</th>
            </tr>
            <tr>
              <th>ك.و</th>
              <th>المبلغ</th>
              <th>الاستهلاك الشهري (جنيه)</th>
              <th>ملاحظات</th>
              <th>المتر</th>
              <th>المبلغ</th>
              <th>الاستهلاك الشهري (جنيه)</th>
              <th>ملاحظات</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className={extractCharge(row.electricity_note) || extractCharge(row.water_note) ? 'charge-row' : ''}>
                <td><input type="date" value={row.reading_date || ''} onChange={(e) => updateRow(row.id, 'reading_date', e.target.value)} /></td>
                <td><input type="number" step="0.01" value={row.electricity_kw ?? ''} onChange={(e) => updateRow(row.id, 'electricity_kw', e.target.value)} /></td>
                <td><input type="number" step="0.01" value={row.electricity_amount ?? ''} onChange={(e) => updateRow(row.id, 'electricity_amount', e.target.value)} /></td>
                <td><input className="consumption-input" type="number" step="0.01" value={row.electricity_consumption ?? ''} onChange={(e) => updateRow(row.id, 'electricity_consumption', e.target.value)} placeholder={formatValue(electricityConsumption[row.id])} /></td>
                <td><input className="note" value={row.electricity_note ?? ''} onChange={(e) => updateRow(row.id, 'electricity_note', e.target.value)} placeholder="مثال: شحن 1500" /></td>
                <td><input type="number" step="0.01" value={row.water_meter ?? ''} onChange={(e) => updateRow(row.id, 'water_meter', e.target.value)} /></td>
                <td><input type="number" step="0.01" value={row.water_amount ?? ''} onChange={(e) => updateRow(row.id, 'water_amount', e.target.value)} /></td>
                <td><input className="consumption-input" type="number" step="0.01" value={row.water_consumption ?? ''} onChange={(e) => updateRow(row.id, 'water_consumption', e.target.value)} placeholder={formatValue(waterConsumption[row.id])} /></td>
                <td><input className="note" value={row.water_note ?? ''} onChange={(e) => updateRow(row.id, 'water_note', e.target.value)} placeholder="مثال: شحن 300" /></td>
                <td><button className="danger" onClick={() => onDelete(row.id, 'utility')}>حذف</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function GasTable({ rows, setRows, onDelete }) {
  const gasConsumption = useMemo(
    () => calcMoneyConsumption(rows, 'gas_price', 'gas_note'),
    [rows]
  );

  const updateRow = (id, key, value) => {
    setRows((oldRows) => oldRows.map((row) => (row.id === id ? { ...row, [key]: value } : row)));
  };

  const addRow = () => {
    setRows((oldRows) => [
      ...oldRows,
      { id: makeId(), gas_date: '', gas_price: '', gas_consumption: '', gas_note: '', row_order: oldRows.length + 1 },
    ]);
  };

  const addChargeRow = () => {
    const chargeValue = window.prompt('قيمة شحن الغاز؟');
    if (!chargeValue) return;
    setRows((oldRows) => [
      ...oldRows,
      { id: makeId(), gas_date: '', gas_price: '', gas_consumption: '', gas_note: `شحن ${chargeValue}`, row_order: oldRows.length + 1 },
    ]);
  };

  const recalculateConsumption = () => {
    const ok = window.confirm('ده هيعيد حساب كل خانات الاستهلاك الشهري للغاز حسب الرصيد والشحن. تكمل؟');
    if (!ok) return;
    setRows((oldRows) => fillGasConsumption(oldRows, true));
  };

  return (
    <section className="card gas-card">
      <div className="section-head">
        <div>
          <h2>الغاز</h2>
          <p>الاستهلاك الشهري للغاز بالجنيه مثل الشيت، متاح للتعديل يدويًا، وتقدر تعيد حسابه تلقائيًا من الرصيد والشحن.</p>
        </div>
        <div className="buttons-wrap">
          <button className="secondary" onClick={recalculateConsumption}>حساب الاستهلاك تلقائيًا</button>
          <button className="secondary" onClick={addChargeRow}>+ شحن غاز</button>
          <button onClick={addRow}>+ إضافة قراءة غاز</button>
        </div>
      </div>

      <div className="table-wrap gas-table">
        <table>
          <thead>
            <tr className="group-header">
              <th rowSpan="2">تاريخ الغاز</th>
              <th colSpan="3">الغاز</th>
              <th rowSpan="2">إدارة</th>
            </tr>
            <tr>
              <th>السعر / الرصيد</th>
              <th>الاستهلاك الشهري (جنيه)</th>
              <th>ملاحظات</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className={extractCharge(row.gas_note) ? 'charge-row' : ''}>
                <td><input type="date" value={row.gas_date || ''} onChange={(e) => updateRow(row.id, 'gas_date', e.target.value)} /></td>
                <td><input type="number" step="0.01" value={row.gas_price ?? ''} onChange={(e) => updateRow(row.id, 'gas_price', e.target.value)} /></td>
                <td><input className="consumption-input" type="number" step="0.01" value={row.gas_consumption ?? ''} onChange={(e) => updateRow(row.id, 'gas_consumption', e.target.value)} placeholder={formatValue(gasConsumption[row.id])} /></td>
                <td><input className="note" value={row.gas_note ?? ''} onChange={(e) => updateRow(row.id, 'gas_note', e.target.value)} placeholder="مثال: شحن 200" /></td>
                <td><button className="danger" onClick={() => onDelete(row.id, 'gas')}>حذف</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState('utility');
  const [utilityRows, setUtilityRows] = useState(() => fillUtilityConsumption(loadSavedRows(STORAGE_KEYS.utility, seedUtilityRows)));
  const [gasRows, setGasRows] = useState(() => fillGasConsumption(loadSavedRows(STORAGE_KEYS.gas, seedGasRows)));
  const [status, setStatus] = useState('جاهز');

  useEffect(() => {
    async function loadFromSupabase() {
      if (!hasSupabase) return;
      setStatus('جاري تحميل البيانات...');
      const [utilityResult, gasResult] = await Promise.all([
        supabase.from('utility_rows').select('*').order('row_order', { ascending: true }),
        supabase.from('gas_rows').select('*').order('row_order', { ascending: true }),
      ]);

      if (utilityResult.error || gasResult.error) {
        setStatus('في مشكلة في الاتصال بقاعدة البيانات. راجع إعدادات Supabase.');
        console.error(utilityResult.error || gasResult.error);
        return;
      }

      if (utilityResult.data?.length) setUtilityRows(fillUtilityConsumption(utilityResult.data));
      if (gasResult.data?.length) setGasRows(fillGasConsumption(gasResult.data));
      setStatus('تم تحميل البيانات.');
    }
    loadFromSupabase();
  }, []);

  useEffect(() => saveRowsInBrowser(STORAGE_KEYS.utility, utilityRows), [utilityRows]);
  useEffect(() => saveRowsInBrowser(STORAGE_KEYS.gas, gasRows), [gasRows]);

  const saveAll = async () => {
    const orderedUtility = utilityRows.map((row, index) => ({ ...row, row_order: index + 1 }));
    const orderedGas = gasRows.map((row, index) => ({ ...row, row_order: index + 1 }));

    setUtilityRows(orderedUtility);
    setGasRows(orderedGas);
    saveRowsInBrowser(STORAGE_KEYS.utility, orderedUtility);
    saveRowsInBrowser(STORAGE_KEYS.gas, orderedGas);

    if (!hasSupabase) {
      setStatus('أضف إعدادات Supabase عشان البيانات تتحفظ أونلاين.');
      return;
    }

    setStatus('جاري الحفظ...');
    const utilityPayload = orderedUtility.map((row) => ({
      id: row.id,
      reading_date: dateOrNull(row.reading_date),
      electricity_kw: numberOrNull(row.electricity_kw),
      electricity_amount: numberOrNull(row.electricity_amount),
      electricity_consumption: numberOrNull(row.electricity_consumption),
      electricity_note: textOrNull(row.electricity_note),
      water_meter: numberOrNull(row.water_meter),
      water_amount: numberOrNull(row.water_amount),
      water_consumption: numberOrNull(row.water_consumption),
      water_note: textOrNull(row.water_note),
      row_order: row.row_order,
    }));

    const gasPayload = orderedGas.map((row) => ({
      id: row.id,
      gas_date: dateOrNull(row.gas_date),
      gas_price: numberOrNull(row.gas_price),
      gas_consumption: numberOrNull(row.gas_consumption),
      gas_note: textOrNull(row.gas_note),
      row_order: row.row_order,
    }));

    const zeroId = '00000000-0000-0000-0000-000000000000';

    const [clearUtility, clearGas] = await Promise.all([
      supabase.from('utility_rows').delete().neq('id', zeroId),
      supabase.from('gas_rows').delete().neq('id', zeroId),
    ]);

    if (clearUtility.error || clearGas.error) {
      setStatus('فشل تحديث البيانات القديمة. راجع إعدادات قاعدة البيانات.');
      console.error(clearUtility.error || clearGas.error);
      return;
    }

    const [utilityResult, gasResult] = await Promise.all([
      utilityPayload.length ? supabase.from('utility_rows').insert(utilityPayload) : { error: null },
      gasPayload.length ? supabase.from('gas_rows').insert(gasPayload) : { error: null },
    ]);

    if (utilityResult.error || gasResult.error) {
      setStatus('الحفظ فشل. راجع إعدادات قاعدة البيانات.');
      console.error(utilityResult.error || gasResult.error);
      return;
    }

    setStatus('تم حفظ البيانات بنجاح وتحديث قاعدة البيانات بالقيم الجديدة.');
  };

  const deleteRow = async (id, type) => {
    const ok = window.confirm('متأكد إنك عايز تحذف الصف ده؟');
    if (!ok) return;

    if (type === 'utility') setUtilityRows((rows) => rows.filter((row) => row.id !== id));
    if (type === 'gas') setGasRows((rows) => rows.filter((row) => row.id !== id));

    if (hasSupabase) {
      const table = type === 'utility' ? 'utility_rows' : 'gas_rows';
      const { error } = await supabase.from(table).delete().eq('id', id);
      if (error) {
        setStatus('الصف اتحذف من الشاشة لكن حصلت مشكلة في قاعدة البيانات.');
        console.error(error);
      } else {
        setStatus('تم حذف الصف.');
      }
    }
  };

  const resetToSeed = () => {
    const ok = window.confirm('ده هيرجع البيانات الأساسية من الشيت ويمسح أي تعديل غير محفوظ. تكمل؟');
    if (!ok) return;
    setUtilityRows(fillUtilityConsumption(seedUtilityRows));
    setGasRows(fillGasConsumption(seedGasRows));
    setStatus('تم استرجاع بيانات الشيت. اضغط حفظ البيانات عشان تترفع على قاعدة البيانات.');
  };

  const exportExcel = () => {
    const utilitySheet = utilityRows.map((row) => ({
      'تاريخ القراءة': row.reading_date || '',
      'الكهرباء - ك.و': row.electricity_kw ?? '',
      'الكهرباء - المبلغ': row.electricity_amount ?? '',
      'الكهرباء - الاستهلاك الشهري (جنيه)': row.electricity_consumption ?? '',
      'الكهرباء - ملاحظات': row.electricity_note ?? '',
      'المياه - متر': row.water_meter ?? '',
      'المياه - المبلغ': row.water_amount ?? '',
      'المياه - الاستهلاك الشهري (جنيه)': row.water_consumption ?? '',
      'المياه - ملاحظات': row.water_note ?? '',
    }));

    const gasSheet = gasRows.map((row) => ({
      'تاريخ الغاز': row.gas_date || '',
      'الغاز - السعر / الرصيد': row.gas_price ?? '',
      'الغاز - الاستهلاك الشهري (جنيه)': row.gas_consumption ?? '',
      'الغاز - ملاحظات': row.gas_note ?? '',
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(utilitySheet), 'الكهرباء والمياه');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gasSheet), 'الغاز');
    XLSX.writeFile(wb, 'متابعة_استهلاك_الكهرباء_والمياه_والغاز.xlsx');
  };

  return (
    <main className="app-shell">
      <header className="hero">
        <div>
          <span className="eyebrow">متابعة المرافق</span>
          <h1>لوحة متابعة الكهرباء والمياه والغاز</h1>
          <p>أدخل الرصيد أو المبلغ لكل قراءة. الاستهلاك الشهري هنا بالجنيه مثل الشيت، وقابل للتعديل يدويًا أو للحساب التلقائي من الرصيد والشحن.</p>
        </div>
        <div className="status-card">
          <span className={hasSupabase ? 'online-dot' : 'offline-dot'} />
          <strong>{hasSupabase ? 'قاعدة البيانات متصلة' : 'قاعدة البيانات غير مربوطة'}</strong>
          <small>{status}</small>
        </div>
      </header>

      <SummaryCards utilityRows={utilityRows} gasRows={gasRows} />

      <nav className="toolbar">
        <div className="tabs" aria-label="اختيار الجدول">
          <button className={activeTab === 'utility' ? 'active' : ''} onClick={() => setActiveTab('utility')}>الكهرباء والمياه</button>
          <button className={activeTab === 'gas' ? 'active' : ''} onClick={() => setActiveTab('gas')}>الغاز</button>
        </div>
        <div className="buttons-wrap">
          <button className="secondary" onClick={resetToSeed}>استرجاع بيانات الشيت</button>
          <button className="secondary" onClick={exportExcel}>تصدير Excel</button>
          <button onClick={saveAll}>حفظ البيانات</button>
        </div>
      </nav>

      {activeTab === 'utility' ? (
        <UtilityTable rows={utilityRows} setRows={setUtilityRows} onDelete={deleteRow} />
      ) : (
        <GasTable rows={gasRows} setRows={setGasRows} onDelete={deleteRow} />
      )}
    </main>
  );
}
