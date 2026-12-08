/** Booking basket: a list of site ids kept in this browser, per signed-in user. */
import { state } from "../state.js";
import { readLocal, writeLocal } from "../utils/dom.js";

const key = () => "om-basket:" + ((state.currentUser && state.currentUser.id) || "local");
export function basket() {
  try {
    const v = JSON.parse(readLocal(key(), "[]"));
    return Array.isArray(v) ? v.filter((x) => typeof x === "string" && state.sites.some((s) => s.id === x)) : [];
  } catch (e) {
    return [];
  }
}
export const setBasket = (ids) => writeLocal(key(), JSON.stringify([...new Set(ids)]));
export const inBasket = (id) => basket().includes(id);
export const toggleBasket = (id) => setBasket(inBasket(id) ? basket().filter((x) => x !== id) : [...basket(), id]);
export const addToBasket = (ids) => setBasket([...basket(), ...ids]);
