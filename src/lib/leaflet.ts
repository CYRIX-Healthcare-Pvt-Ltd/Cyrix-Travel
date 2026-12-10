/*
  Leaflet for every map in the app, with one slip of 1.9.4 mended. A zoom ends 250 ms after it starts; a map closed in
  between (a place picked while the map still zoomed) then had its last move made on a map no longer there: "Cannot read
  properties of undefined (reading '_leaflet_pos')", seen every day on the day page since November (the user, 10 Dec: "fix
  the leaflet error"). A closed map's zoom now just stops. Import maps from here, never from 'leaflet' itself.
*/
import L from 'leaflet'

const map = L.Map.prototype as unknown as { _onZoomTransitionEnd: (this: { _mapPane?: HTMLElement }) => void }
const end = map._onZoomTransitionEnd
map._onZoomTransitionEnd = function () { if (this._mapPane) end.call(this) }

export default L
