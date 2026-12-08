import type { Fix } from './geo'

/*
  E9999 tries a whole day at one desk (the user, 7 Dec: "for e9999 for testing make start n end at home, and when i open
  take visit photo, make 3 random locations"): Start and End my day stand at its home; each visit photo at the next of
  three places near it, in turn. E9999 only.
*/
// Off since 8 Dec (the user: "Real location for all"); E9999 uses the phone's own place again. Kept for another test.
export const testPlacesOn = (_ecode?: string | null) => false
export const testHome: Fix = { lat: 9.4125, lng: 77.0795, accuracy: 8 }
const SPOTS: Fix[] = [
  { lat: 9.4000, lng: 77.0500, accuracy: 8 },
  { lat: 9.3900, lng: 77.0200, accuracy: 8 },
  { lat: 9.3720, lng: 76.9980, accuracy: 8 },
]
const KEY = 'te.testSpot'
const count = () => { try { return Number(localStorage.getItem(KEY)) || 0 } catch { return 0 } }
/** The place the next visit photo is taken at. */
export const testSpot = (): Fix => SPOTS[count() % SPOTS.length]
/** A photo kept: the next one is at the next place. */
export const testSpotUsed = () => { try { localStorage.setItem(KEY, String(count() + 1)) } catch { /* same place again */ } }
