// The shop app asks here for its pass when this device belongs to the staff Home. This address must not change: the shop page names it.
import { call } from "./device.js?v=3fc594a4c315";
export const pass = () => call("/api/home/pass", {});
