// In-memory adapters for application HTTP/browser tests, never real Atlas/provider writes.
const mongoose = require('mongoose');
function install({ mock, nextId }) {
  const collections = {};
  const clone = value => value == null ? value : structuredClone(value);
  const equal = (a, b) => String(a) === String(b);
  function matches(value, filter) { return Object.entries(filter).every(([key, expected]) => {
    if (key === '$or') return expected.some(option => matches(value, option));
    const actual = value[key];
    if (expected && typeof expected === 'object' && !(expected instanceof Date)) return Object.entries(expected).every(([op, operand]) => op === '$gt' ? new Date(actual) > new Date(operand) : op === '$ne' ? !equal(actual, operand) : equal(actual, operand));
    return equal(actual, expected);
  }); }
  const query = value => ({ select: () => query(value), session: () => query(value), sort: () => query(Array.isArray(value) ? [...value].reverse() : value), limit: n => query(Array.isArray(value) ? value.slice(0, n) : value), lean: async () => clone(value), then: (yes, no) => Promise.resolve(clone(value)).then(yes, no) });
  for (const name of ['Vacancy', 'ApplicantCv', 'Application', 'ExternalOpportunity']) {
    const Model = require(`../models/${name}`), records = collections[name] = new Map();
    function insert(data) {
      if (name === 'Application' && [...records.values()].some(item => equal(item.user, data.user) && equal(item.vacancy, data.vacancy))) throw Object.assign(new Error('duplicate'), { code: 11000 });
      const value = { ...clone(data), _id: nextId(), revision: 0, createdAt: new Date(), updatedAt: new Date() };
      records.set(value._id, value); return clone(value);
    }
    mock(Model, 'create', async data => Array.isArray(data) ? data.map(insert) : insert(data));
    mock(Model, 'find', filter => query([...records.values()].filter(item => matches(item, filter))));
    mock(Model, 'findById', id => query(records.get(String(id)) || null));
    mock(Model, 'findOne', filter => query([...records.values()].find(item => matches(item, filter)) || null));
    mock(Model, 'findOneAndDelete', async filter => { const item = [...records.values()].find(item => matches(item, filter)); if (item) records.delete(item._id); return clone(item || null); });
    mock(Model, 'findOneAndUpdate', async (filter, update, options) => {
      let item = [...records.values()].find(item => matches(item, filter));
      if (!item && options?.upsert) item = records.get(insert({ ...filter, ...update.$setOnInsert })._id);
      if (!item) return null;
      Object.assign(item, clone(update.$set || {}));
      for (const [key, value] of Object.entries(update.$inc || {})) item[key] = (item[key] || 0) + value;
      for (const [key, value] of Object.entries(update.$push || {})) (item[key] ||= []).push(clone(value));
      return clone(item);
    });
  }
  mock(mongoose.connection, 'transaction', async fn => {
    const before = Object.fromEntries(Object.entries(collections).map(([name, records]) => [name, clone([...records.entries()])]));
    try { return await fn({ fixture: true }); }
    catch (error) { for (const [name, entries] of Object.entries(before)) { collections[name].clear(); entries.forEach(([key, value]) => collections[name].set(key, value)); } throw error; }
  });
  return collections;
}
module.exports = { install };
