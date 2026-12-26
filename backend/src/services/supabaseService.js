import { supabase } from '../config/supabase.js';

/**
 * Shared Free-Tier-Safe Batch Query Utility
 * Transparently paginates past PostgREST's silent 1,000-row cap using .range(from, to)
 * while enforcing a safe maxRows memory ceiling for Render Free Tier (512 MB RAM).
 */
export const queryAllBatched = async (buildQueryFn, { batchSize = 1000, maxRows = 50000 } = {}) => {
  const safeBatchSize = Math.max(100, Math.min(1000, batchSize));
  const allRows = [];
  let offset = 0;

  while (offset < maxRows) {
    const remaining = maxRows - offset;
    const step = Math.min(safeBatchSize, remaining);
    const { data, error } = await buildQueryFn(offset, offset + step - 1);
    if (error) throw error;

    const chunk = Array.isArray(data) ? data : [];
    allRows.push(...chunk);
    if (chunk.length < step) break;
    offset += step;
  }

  return allRows;
};

export const supabaseService = {
  // Query helpers (batched past PostgREST 1,000-row cap with optional column pruning)
  async selectAll(table, orderBy = 'created_at', ascending = true, options = {}) {
    if (!supabase) {
      throw new Error('Supabase client is not initialized. Please verify SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY environment variables.');
    }
    const columns = options.columns || '*';
    const maxRows = options.maxRows || 50000;
    return queryAllBatched(
      (from, to) => supabase.from(table).select(columns).order(orderBy, { ascending }).range(from, to),
      { batchSize: options.batchSize || 1000, maxRows }
    );
  },

  async select(table, orderBy = 'created_at', ascending = true) {
    return this.selectAll(table, orderBy, ascending);
  },

  async selectById(table, id) {
    if (!supabase) {
      throw new Error('Supabase client is not initialized.');
    }
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async insert(table, row) {
    if (!supabase) {
      throw new Error('Supabase client is not initialized.');
    }
    const { data, error } = await supabase
      .from(table)
      .insert([row])
      .select();
    if (error) throw error;
    return data && data[0] ? data[0] : null;
  },

  async update(table, id, row) {
    if (!supabase) {
      throw new Error('Supabase client is not initialized.');
    }
    const { data, error } = await supabase
      .from(table)
      .update(row)
      .eq('id', id)
      .select();
    if (error) throw error;
    return data && data[0] ? data[0] : null;
  },

  async delete(table, id) {
    if (!supabase) {
      throw new Error('Supabase client is not initialized.');
    }
    const { error } = await supabase
      .from(table)
      .delete()
      .eq('id', id);
    if (error) throw error;
    return true;
  },

  async deleteByField(table, field, value) {
    if (!supabase) {
      throw new Error('Supabase client is not initialized.');
    }
    const { error } = await supabase
      .from(table)
      .delete()
      .eq(field, value);
    if (error) throw error;
    return true;
  },
};
