// The default app and Node tests stay local. Only the hosted build opts in.
export const hosted = import.meta.env?.MODE === 'hosted'
export const validAccess = code => /^[a-f0-9]{32}$/.test(code.trim())
