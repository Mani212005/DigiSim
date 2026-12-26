/**
 * @file apiUrl.ts
 * @description Where the API lives. Empty means the same site, which is how the Worker serves it.
 */

export const API_URL = process.env.REACT_APP_API_URL ?? '';
