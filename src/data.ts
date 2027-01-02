import { Dataset, DialysisSession, Patient, PrescriptionLine } from './types';

/** The two branches the demo runs with: the main unit and the smaller one. */
export const BRANCH_MAIN = 'BR-DXB';
export const BRANCH_SECOND = 'BR-SHJ';

export const WINDOW_START = '2026-12-07'; // Monday - "today"
export const WINDOW_DAYS = 14;
export const OPERATING_WEEKDAYS = [0, 1, 2, 3, 4, 6]; // closed Friday (5) in Egypt

export function addDays(date: string, days: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function weekday(date: string): number {
  return new Date(date + 'T00:00:00Z').getUTCDay();
}

export function isOperatingDay(date: string): boolean {
  return OPERATING_WEEKDAYS.includes(weekday(date));
}

/** The standard items one dialysis session uses, before any patient's prescription. */
export const STANDARD_SESSION: PrescriptionLine[] = [
  { itemId: 'dialyzer', quantityPerSession: 1 },
  { itemId: 'bloodline', quantityPerSession: 1 },
  { itemId: 'bicarbonate', quantityPerSession: 1 },
  { itemId: 'avf_needle', quantityPerSession: 2 },
  { itemId: 'gloves', quantityPerSession: 4 },
  { itemId: 'disinfectant', quantityPerSession: 0.05 },
];

function standardPrescription(): PrescriptionLine[] {
  return STANDARD_SESSION.map((l) => ({ ...l }));
}

/**
 * The roster: fourteen patients on the center's schedule, each with the dialyzer
 * and the dialysate their nephrologist prescribed. The need the projection uses
 * is the sum over the scheduled sessions of these lines, not a flat number.
 */
function buildPatients(): Patient[] {
  const patients: Patient[] = [];
  for (let i = 1; i <= 14; i++) {
    const highFlux = i === 4 || i === 11;
    patients.push({
      patientCode: 'P' + String(i).padStart(2, '0'),
      dialyzerType: highFlux ? 'FX100' : 'FX80',
      solution: highFlux ? 'Bicarbonate 35 mmol/L' : 'Bicarbonate 32 mmol/L',
      prescription: standardPrescription(),
      sessionsPerWeek: 3,
      firstSessionDate: WINDOW_START,
    });
  }
  return patients;
}

function buildSessions(): DialysisSession[] {
  const sessions: DialysisSession[] = [];
  let idx = 0;
  for (let d = 0; d < WINDOW_DAYS; d++) {
    const date = addDays(WINDOW_START, d);
    if (!isOperatingDay(date)) continue;
    // Five sessions a day at the main unit, two at the smaller branch: 60 and 24
    // over the twelve operating days of the window.
    for (let s = 0; s < 7; s++) {
      idx++;
      const atMain = s < 5;
      sessions.push({
        sessionId: 'SES-' + String(idx).padStart(3, '0'),
        branchId: atMain ? BRANCH_MAIN : BRANCH_SECOND,
        patientCode: 'P' + String((idx % 14) + 1).padStart(2, '0'),
        date,
        shift: atMain ? (s < 3 ? 1 : 2) : 3,
        status: 'scheduled',
      });
    }
  }
  return sessions;
}

export function buildDataset(): Dataset {
  return {
    now: '2026-12-07T03:00:00Z',
    lastInventoryUpdate: '2026-12-07T02:30:00Z',
    settings: {
      forecastHorizonDays: WINDOW_DAYS,
      safetyDays: 1,
      freshnessThresholdHours: 48,
      nearExpiryDays: 30,
      approvalLimit: 50000,
      currency: 'AED',
      // A van between the two branches: approved today, on the shelf tomorrow morning.
      transferLeadDays: 1,
      // A month on the shelf without the horizon using it is stock that has stopped moving.
      stagnantDays: 30,
    },
    branches: [
      { branchId: BRANCH_MAIN, name: 'Dubai', city: 'Dubai',
        pharmacistName: 'Pharmacist, Dubai', pharmacistEmail: 'pharmacist.dubai@sessio.demo' },
      { branchId: BRANCH_SECOND, name: 'Sharjah', city: 'Sharjah',
        pharmacistName: 'Pharmacist, Sharjah', pharmacistEmail: 'pharmacist.sharjah@sessio.demo' },
    ],
    items: [
      { itemId: 'dialyzer', name: 'Dialyzer', unit: 'unit', quantityPerSession: 1, safetyDays: 1, shelfLifeDays: 730, minimumStock: 40, reorderPoint: 60, referenceUnitPrice: 320 },
      { itemId: 'bloodline', name: 'Bloodline', unit: 'unit', quantityPerSession: 1, safetyDays: 1, shelfLifeDays: 540, minimumStock: 40, reorderPoint: 60, referenceUnitPrice: 150 },
      { itemId: 'bicarbonate', name: 'Bicarbonate cartridge', unit: 'unit', quantityPerSession: 1, safetyDays: 1, shelfLifeDays: 365, minimumStock: 40, reorderPoint: 60, referenceUnitPrice: 55 },
      { itemId: 'avf_needle', name: 'AV fistula needle', unit: 'unit', quantityPerSession: 2, safetyDays: 1, shelfLifeDays: 1095, minimumStock: 100, reorderPoint: 150, referenceUnitPrice: 18 },
      { itemId: 'gloves', name: 'Examination gloves', unit: 'pair', quantityPerSession: 4, safetyDays: 1, shelfLifeDays: 1095, minimumStock: 300, reorderPoint: 450, referenceUnitPrice: 3.5 },
      { itemId: 'disinfectant', name: 'Dialysis disinfectant', unit: 'litre', quantityPerSession: 0.05, safetyDays: 1, shelfLifeDays: 730, minimumStock: 5, reorderPoint: 8, referenceUnitPrice: 140 },
    ],
    batches: [
      // Dubai, the main unit: 60 sessions over the window.
      { batchId: 'D-1', branchId: BRANCH_MAIN, itemId: 'dialyzer', quantity: 10, remaining: 10, expiry: '2027-11-20', received: '2026-11-20' },
      { batchId: 'BL-1', branchId: BRANCH_MAIN, itemId: 'bloodline', quantity: 200, remaining: 200, expiry: '2027-05-15', received: '2026-11-15' },
      { batchId: 'BC-1', branchId: BRANCH_MAIN, itemId: 'bicarbonate', quantity: 60, remaining: 60, expiry: '2027-03-20', received: '2026-11-10' },
      { batchId: 'BC-2', branchId: BRANCH_MAIN, itemId: 'bicarbonate', quantity: 40, remaining: 40, expiry: '2027-06-30', received: '2026-11-20' },
      // Short-dated delivery received on a closed day: expires the day it arrives.
      { batchId: 'BC-3', branchId: BRANCH_MAIN, itemId: 'bicarbonate', quantity: 15, remaining: 15, expiry: '2026-12-11', received: '2026-12-11' },
      { batchId: 'AVF-1', branchId: BRANCH_MAIN, itemId: 'avf_needle', quantity: 400, remaining: 400, expiry: '2028-01-01', received: '2026-11-01' },
      { batchId: 'GLV-1', branchId: BRANCH_MAIN, itemId: 'gloves', quantity: 1500, remaining: 1500, expiry: '2028-06-01', received: '2026-11-01' },
      { batchId: 'DIS-1', branchId: BRANCH_MAIN, itemId: 'disinfectant', quantity: 20, remaining: 20, expiry: '2027-09-01', received: '2026-11-01' },
      // Sharjah, the smaller branch: 24 sessions, its own shelf. More dialyzers than
      // its own schedule uses, and only 12 bicarbonate cartridges for 24 sessions.
      { batchId: 'D-2', branchId: BRANCH_SECOND, itemId: 'dialyzer', quantity: 30, remaining: 30, expiry: '2027-09-01', received: '2026-11-18' },
      { batchId: 'BL-2', branchId: BRANCH_SECOND, itemId: 'bloodline', quantity: 40, remaining: 40, expiry: '2027-08-01', received: '2026-11-18' },
      { batchId: 'BC-4', branchId: BRANCH_SECOND, itemId: 'bicarbonate', quantity: 12, remaining: 12, expiry: '2027-04-15', received: '2026-11-18' },
      { batchId: 'AVF-2', branchId: BRANCH_SECOND, itemId: 'avf_needle', quantity: 120, remaining: 120, expiry: '2028-02-01', received: '2026-11-18' },
      { batchId: 'GLV-2', branchId: BRANCH_SECOND, itemId: 'gloves', quantity: 400, remaining: 400, expiry: '2028-07-01', received: '2026-11-18' },
      { batchId: 'DIS-2', branchId: BRANCH_SECOND, itemId: 'disinfectant', quantity: 6, remaining: 6, expiry: '2027-10-01', received: '2026-11-18' },
    ],
    sessions: buildSessions(),
    patients: buildPatients(),
    suppliers: [
      { supplierId: 'SUP-FAST', name: 'Al Noor Medical (fast)', leadTimeDays: 2, reliability: 0.92, active: true, lastVerified: '2026-12-01' },
      { supplierId: 'SUP-SLOW', name: 'Emirates Renal Distribution', leadTimeDays: 5, reliability: 0.85, active: true, lastVerified: '2026-11-20' },
    ],
    supplierItems: [
      { supplierId: 'SUP-FAST', itemId: 'dialyzer', availableQuantity: 40, unitPrice: 320, currency: 'AED', lastUpdated: '2026-12-06' },
      { supplierId: 'SUP-SLOW', itemId: 'dialyzer', availableQuantity: 120, unitPrice: 295, currency: 'AED', lastUpdated: '2026-12-05' },
    ],
    orders: [
      { orderId: 'PO-1001', branchId: BRANCH_MAIN, supplierId: 'SUP-SLOW', itemId: 'dialyzer', quantity: 84, expectedDate: '2026-12-08', status: 'approved' },
      // The next routine orders the center intends to place. 'planned' orders are not
      // part of the risk projection: only approved orders are treated as arriving.
      { orderId: 'PO-2001', branchId: BRANCH_MAIN, supplierId: 'SUP-SLOW', itemId: 'bloodline', quantity: 60, expectedDate: '2026-12-15', status: 'planned' },
      { orderId: 'PO-2002', branchId: BRANCH_MAIN, supplierId: 'SUP-SLOW', itemId: 'bicarbonate', quantity: 60, expectedDate: '2026-12-15', status: 'planned' },
      { orderId: 'PO-2003', branchId: BRANCH_MAIN, supplierId: 'SUP-SLOW', itemId: 'avf_needle', quantity: 100, expectedDate: '2026-12-15', status: 'planned' },
      { orderId: 'PO-2004', branchId: BRANCH_MAIN, supplierId: 'SUP-SLOW', itemId: 'gloves', quantity: 200, expectedDate: '2026-12-15', status: 'planned' },
      { orderId: 'PO-2005', branchId: BRANCH_MAIN, supplierId: 'SUP-SLOW', itemId: 'disinfectant', quantity: 10, expectedDate: '2026-12-15', status: 'planned' },
    ],
  };
}

/** Scenario switch: the confirmed dialyzer order slips by five days. */
export function applySupplierDelay(ds: Dataset, newExpectedDate = '2026-12-13'): Dataset {
  const clone: Dataset = JSON.parse(JSON.stringify(ds));
  for (const order of clone.orders) {
    if (order.orderId === 'PO-1001') order.expectedDate = newExpectedDate;
  }
  return clone;
}

/** Scenario switch: inventory feed has gone stale (forces low confidence). */
export function makeDataStale(ds: Dataset): Dataset {
  const clone: Dataset = JSON.parse(JSON.stringify(ds));
  clone.lastInventoryUpdate = '2026-11-25T05:30:00Z';
  return clone;
}

/**
 * Scenario switch: new patients join the roster from 14 Dec.
 *
 * Two of them are on the center's standard prescription, one needs two
 * bicarbonate cartridges a session (higher dialysate flow, FX100 dialyzer),
 * and two are booked at the smaller branch. Their sessions are added to the
 * schedule, so the projection has to answer a question it was not asked before:
 * what do the patients who start next week need, and does the stock still cover
 * the sessions that were already booked.
 */
export function withNewPatients(ds: Dataset): Dataset {
  const clone: Dataset = JSON.parse(JSON.stringify(ds));
  const heavy: PrescriptionLine[] = standardPrescription()
    .map((l) => (l.itemId === 'bicarbonate' ? { ...l, quantityPerSession: 2 } : l));

  const added: Patient[] = [
    { patientCode: 'P15', dialyzerType: 'FX80', solution: 'Bicarbonate 32 mmol/L',
      prescription: standardPrescription(), sessionsPerWeek: 3, firstSessionDate: '2026-12-14', newPatient: true },
    { patientCode: 'P16', dialyzerType: 'FX80', solution: 'Bicarbonate 32 mmol/L',
      prescription: standardPrescription(), sessionsPerWeek: 3, firstSessionDate: '2026-12-14', newPatient: true },
    { patientCode: 'P17', dialyzerType: 'FX80', solution: 'Bicarbonate 32 mmol/L',
      prescription: standardPrescription(), sessionsPerWeek: 3, firstSessionDate: '2026-12-15', newPatient: true },
    { patientCode: 'P18', dialyzerType: 'FX100', solution: 'Bicarbonate 35 mmol/L',
      prescription: heavy, sessionsPerWeek: 3, firstSessionDate: '2026-12-14', newPatient: true },
    { patientCode: 'P19', dialyzerType: 'FX80', solution: 'Bicarbonate 32 mmol/L',
      prescription: standardPrescription(), sessionsPerWeek: 3, firstSessionDate: '2026-12-15', newPatient: true },
  ];
  clone.patients = clone.patients.concat(added);

  // The bookings the center has already taken for them: 14 sessions across the
  // second week, on the days each branch runs.
  const bookings: { patientCode: string; branchId: string; dates: string[]; shift: number }[] = [
    { patientCode: 'P15', branchId: BRANCH_MAIN, dates: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'], shift: 1 },
    { patientCode: 'P16', branchId: BRANCH_MAIN, dates: ['2026-12-14', '2026-12-16'], shift: 2 },
    { patientCode: 'P17', branchId: BRANCH_SECOND, dates: ['2026-12-15', '2026-12-17'], shift: 3 },
    { patientCode: 'P18', branchId: BRANCH_MAIN, dates: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'], shift: 2 },
    { patientCode: 'P19', branchId: BRANCH_SECOND, dates: ['2026-12-15', '2026-12-17'], shift: 3 },
  ];
  let n = 0;
  for (const b of bookings) {
    for (const date of b.dates) {
      if (!isOperatingDay(date)) continue;
      n++;
      clone.sessions.push({
        sessionId: 'SES-NEW-' + String(n).padStart(2, '0'),
        branchId: b.branchId,
        patientCode: b.patientCode,
        date,
        shift: b.shift,
        status: 'scheduled',
      });
    }
  }
  return clone;
}
