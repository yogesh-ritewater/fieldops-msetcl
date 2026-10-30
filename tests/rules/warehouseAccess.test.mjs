/**
 * Warehouse users and Dispatch Orders.
 *
 * A 'warehouse' account belongs to one warehouse. It may:
 *   - read the Dispatch Orders of ITS warehouse (list must filter warehouseId),
 *   - write ONLY the Warehouse Quantity and Remarks cells of the BOQ checklist
 *     on the task its warehouse's Dispatch Order points at.
 * Everything else — other warehouses' orders, other cells, other fields, other
 * tasks, warehouses/DOs themselves — must be refused. Admins keep full access.
 *
 * Run: node warehouseAccess.test.mjs ../../firestore.rules
 */
import fs from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import {
  doc, setDoc, getDoc, updateDoc, collection, query, where, getDocs, FieldPath,
} from 'firebase/firestore';

const [host, portStr] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
const testEnv = await initializeTestEnvironment({
  projectId: 'demo-warehouse-access',
  firestore: { rules: fs.readFileSync(process.argv[2], 'utf8'), host, port: Number(portStr) },
});

let pass = 0; const fail = [];
const allow = async (l, fn) => {
  try { await assertSucceeds(fn()); pass++; console.log(`  ok   ALLOW  ${l}`); }
  catch (e) { fail.push(`ALLOW expected but DENIED: ${l} :: ${e.message}`); console.log(`  FAIL ALLOW  ${l}`); }
};
const deny = async (l, fn) => {
  try { await assertFails(fn()); pass++; console.log(`  ok   DENY   ${l}`); }
  catch { fail.push(`DENY expected but ALLOWED: ${l}`); console.log(`  FAIL DENY   ${l}`); }
};

await testEnv.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'users', 'admin1'), { role: 'admin', active: true, name: 'Admin' });
  await setDoc(doc(db, 'users', 'wh1'), { role: 'warehouse', active: true, name: 'WH Pune', warehouseId: 'pune' });
  await setDoc(doc(db, 'users', 'wh2'), { role: 'warehouse', active: true, name: 'WH Nagpur', warehouseId: 'nagpur' });
  await setDoc(doc(db, 'users', 'whNone'), { role: 'warehouse', active: true, name: 'WH unlinked', warehouseId: null });
  await setDoc(doc(db, 'users', 'rep1'), { role: 'field', active: true, name: 'Other FE' });
  await setDoc(doc(db, 'users', 'f1'), { role: 'field', active: true, name: 'FE' });

  await setDoc(doc(db, 'warehouses', 'pune'), { name: 'Pune', archived: false });

  // Site s1 dispatches from Pune; its BOQ task is s1_matdel.
  await setDoc(doc(db, 'dispatchOrders', 's1_matdel'), {
    siteId: 's1', warehouseId: 'pune', warehouseName: 'Pune', taskId: 's1_matdel', siteRepUid: 'rep1',
  });
  // Site s2 dispatches from Nagpur.
  await setDoc(doc(db, 'dispatchOrders', 's2_matdel'), {
    siteId: 's2', warehouseId: 'nagpur', warehouseName: 'Nagpur', taskId: 's2_matdel', siteRepUid: null,
  });

  const task = (siteId) => ({
    siteId, status: 'pending', assignedTo: 'f1', approverUid: null,
    subtaskAnswers: { 'q1': { value: 'yes', type: 'yesno' }, 'dl:rtu:survey': { value: '1', type: 'text' } },
    subtaskPhotos: {}, updatedAt: new Date(),
  });
  await setDoc(doc(db, 'siteTasks', 's1_matdel'), task('s1'));
  await setDoc(doc(db, 'siteTasks', 's1_sitinst'), task('s1'));   // another task on the same site
  await setDoc(doc(db, 'siteTasks', 's2_matdel'), task('s2'));
});

const as = (uid) => testEnv.authenticatedContext(uid).firestore();
const cell = (db, taskId, key, value) =>
  updateDoc(doc(db, 'siteTasks', taskId), new FieldPath('subtaskAnswers', key), { value, type: 'text' }, 'updatedAt', new Date());

console.log('\n-- Dispatch Orders: read --');
await allow('warehouse lists its own warehouse\'s orders', () =>
  getDocs(query(collection(as('wh1'), 'dispatchOrders'), where('warehouseId', '==', 'pune'))));
await deny('warehouse lists ANOTHER warehouse\'s orders', () =>
  getDocs(query(collection(as('wh1'), 'dispatchOrders'), where('warehouseId', '==', 'nagpur'))));
await deny('warehouse lists all orders unfiltered', () => getDocs(collection(as('wh1'), 'dispatchOrders')));
await allow('warehouse gets its own order', () => getDoc(doc(as('wh1'), 'dispatchOrders', 's1_matdel')));
await deny('warehouse gets another warehouse\'s order', () => getDoc(doc(as('wh1'), 'dispatchOrders', 's2_matdel')));
await deny('unlinked warehouse user gets an order', () => getDoc(doc(as('whNone'), 'dispatchOrders', 's1_matdel')));
await allow('FE assigned to the task gets its order', () => getDoc(doc(as('f1'), 'dispatchOrders', 's1_matdel')));
await deny('unassigned user gets an order', () => getDoc(doc(as('rep1'), 'dispatchOrders', 's1_matdel')));
await allow('admin gets any order', () => getDoc(doc(as('admin1'), 'dispatchOrders', 's2_matdel')));

console.log('\n-- Dispatch Orders / warehouses: write --');
await deny('warehouse edits its own order', () => updateDoc(doc(as('wh1'), 'dispatchOrders', 's1_matdel'), { warehouseId: 'nagpur' }));
await allow('warehouse sets the dispatch date on its own order', () =>
  updateDoc(doc(as('wh1'), 'dispatchOrders', 's1_matdel'), { dispatchDate: '2026-11-01', dispatchNote: null, updatedAt: new Date() }));
await deny('warehouse sets the dispatch date on another order', () =>
  updateDoc(doc(as('wh1'), 'dispatchOrders', 's2_matdel'), { dispatchDate: '2026-11-01', updatedAt: new Date() }));
await deny('warehouse creates an order', () => setDoc(doc(as('wh1'), 'dispatchOrders', 's9'), { warehouseId: 'pune' }));
await deny('warehouse edits a warehouse', () => updateDoc(doc(as('wh1'), 'warehouses', 'pune'), { name: 'x' }));
await allow('admin creates an order', () => setDoc(doc(as('admin1'), 'dispatchOrders', 's9'), { siteId: 's9', warehouseId: 'pune' }));
await allow('admin edits a warehouse', () => updateDoc(doc(as('admin1'), 'warehouses', 'pune'), { name: 'Pune Central' }));
await allow('any signed-in user reads warehouses', () => getDoc(doc(as('f1'), 'warehouses', 'pune')));

console.log('\n-- BOQ checklist cells on its order\'s task --');
await allow('warehouse writes Warehouse Quantity', () => cell(as('wh1'), 's1_matdel', 'dl:rtu:warehouse', '1'));
await allow('warehouse writes Remarks', () => cell(as('wh1'), 's1_matdel', 'dl:frtu:remarks', 'Packed'));
await deny('warehouse writes Received Quantity', () => cell(as('wh1'), 's1_matdel', 'dl:rtu:received', '1'));
await deny('warehouse writes Modified by Admin', () => cell(as('wh1'), 's1_matdel', 'dl:rtu:modified', '2'));
await deny('warehouse rewrites the survey figure', () => cell(as('wh1'), 's1_matdel', 'dl:rtu:survey', '9'));
await deny('warehouse writes a normal checklist answer', () => cell(as('wh1'), 's1_matdel', 'q1', 'no'));
await deny('warehouse changes status', () =>
  updateDoc(doc(as('wh1'), 'siteTasks', 's1_matdel'), { status: 'completed' }));
await deny('warehouse writes photos', () =>
  updateDoc(doc(as('wh1'), 'siteTasks', 's1_matdel'), new FieldPath('subtaskPhotos', 'dl:rtu'), ['x']));
await deny('warehouse writes another task on the same site', () => cell(as('wh1'), 's1_sitinst', 'dl:rtu:warehouse', '1'));
await deny('warehouse writes ANOTHER warehouse\'s task', () => cell(as('wh1'), 's2_matdel', 'dl:rtu:warehouse', '1'));
await deny('another user writes a warehouse cell', () => cell(as('rep1'), 's1_matdel', 'dl:rtu:warehouse', '1'));
await allow('warehouse writes the remarks history', () => cell(as('wh1'), 's1_matdel', 'dl:rtu:remarksLog', '[]'));
await allow('admin writes any cell', () => cell(as('admin1'), 's1_matdel', 'dl:rtu:received', '1'));

await testEnv.cleanup();
console.log(`\n${pass} passed, ${fail.length} failed`);
if (fail.length) { fail.forEach((f) => console.log('  ' + f)); process.exit(1); }
