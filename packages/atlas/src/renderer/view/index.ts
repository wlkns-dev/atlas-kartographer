/**
 * @module renderer/view
 * MapView: DOM interaction layer on top of the scene (ADR-0005). Browser only.
 * @since 0.1.0
 */

export { createMapView, type MapView, type MapViewEvents, type MapViewOptions, type Unsubscribe } from "./map-view.js";
export { connectAtlas, type AtlasViewTarget } from "./connect.js";
export {
  composeStates,
  fitTargetBounds,
  hitTest,
  keyAction,
  limitCamera,
  pinchCamera,
  wheelZoomFactor,
  zoomLimits,
  PAN_STEP,
  type FitTarget,
  type InteractionState,
  type KeyAction,
  type ViewLimitsOptions,
} from "./logic.js";
