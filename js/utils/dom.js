/** Tiny DOM and localStorage helpers. */

export const readLocal = (k, v) => {
  try {
    return localStorage.getItem(k) ?? v;
  } catch (e) {
    return v;
  }
};

export const writeLocal = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch (e) {}
};

export const $ = (s) => document.querySelector(s);
