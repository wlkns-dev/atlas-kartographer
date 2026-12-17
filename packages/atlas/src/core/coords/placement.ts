/**
 * @module core/coords/placement
 * Image ↔ world transforms for region backgrounds (ADR-0004).
 * Image coordinates (u, v) are normalized to [0, 1] with (0, 0) at the top
 * left; pixel coordinates are (u·width, v·height).
 * @since 0.1.0
 */

import { AtlasError } from "../errors.js";
import {
  affineFromRect,
  applyAffine,
  fitAffine,
  invertAffine,
  isSingular,
  type Affine,
  type AffineFit,
} from "../geometry/affine.js";
import { boundsOfPoints, isValidRect, type Rect, type Vec2 } from "../geometry/vec.js";

export interface RectPlacement {
  readonly type: "rect";
  readonly bounds: Rect;
}
export interface AffinePlacement {
  readonly type: "affine";
  /** `[a, b, c, d, e, f]`: x = a·u + c·v + e, y = b·u + d·v + f. */
  readonly matrix: readonly number[];
}
export interface ControlPointPlacement {
  readonly type: "controlPoints";
  readonly points: readonly { readonly image: Vec2; readonly world: Vec2 }[];
}
export type Placement = RectPlacement | AffinePlacement | ControlPointPlacement;

export interface ImageFrame {
  /** Image width in pixels. */
  readonly width: number;
  /** Image height in pixels. */
  readonly height: number;
  readonly placement: Placement;
}

export interface PlacementMatrix {
  /** image (u, v) → world. */
  readonly matrix: Affine;
  /** Present for control-point placements: residual errors in world units. */
  readonly fit?: AffineFit;
}

/** Resolves any placement to an image→world matrix. Throws ATLAS_REGION_PLACEMENT_SINGULAR. */
export function placementToAffine(placement: Placement): PlacementMatrix {
  let result: PlacementMatrix;
  switch (placement.type) {
    case "rect":
      if (!isValidRect(placement.bounds)) {
        throw new AtlasError("ATLAS_REGION_PLACEMENT_SINGULAR", "Placement rectangle needs a positive, finite size", {
          details: { bounds: placement.bounds },
        });
      }
      result = { matrix: affineFromRect(placement.bounds) };
      break;
    case "affine": {
      const m = placement.matrix;
      if (m.length !== 6 || !m.every(Number.isFinite)) {
        throw new AtlasError("ATLAS_ARGUMENT_INVALID", "Affine placement needs 6 finite numbers", {
          details: { matrix: [...m] },
        });
      }
      result = { matrix: [m[0]!, m[1]!, m[2]!, m[3]!, m[4]!, m[5]!] };
      break;
    }
    case "controlPoints": {
      const fit = fitAffine(placement.points.map((p) => ({ from: p.image, to: p.world })));
      result = { matrix: fit.matrix, fit };
      break;
    }
  }
  if (isSingular(result.matrix)) {
    throw new AtlasError("ATLAS_REGION_PLACEMENT_SINGULAR", "Placement maps the image onto a line or point", {
      details: { matrix: [...result.matrix] },
    });
  }
  return result;
}

/** Precomputed transforms for one region image. */
export interface ImageTransform {
  readonly matrix: Affine;
  readonly inverse: Affine;
  readonly fit: AffineFit | undefined;
  /** Axis-aligned world bounds covered by the image. */
  readonly worldBounds: Rect;
  imageToWorld(uv: Vec2): Vec2;
  worldToImage(world: Vec2): Vec2;
  pixelToWorld(px: Vec2): Vec2;
  worldToPixel(world: Vec2): Vec2;
}

export function createImageTransform(frame: ImageFrame): ImageTransform {
  if (!(frame.width > 0 && frame.height > 0 && Number.isFinite(frame.width) && Number.isFinite(frame.height))) {
    throw new AtlasError("ATLAS_ARGUMENT_INVALID", "Image width and height must be positive", {
      details: { width: frame.width, height: frame.height },
    });
  }
  const { matrix, fit } = placementToAffine(frame.placement);
  const inverse = invertAffine(matrix);
  const { width, height } = frame;
  const unitSquare: readonly Vec2[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const corners = unitSquare.map((c) => applyAffine(matrix, c));
  const imageToWorld = (uv: Vec2) => applyAffine(matrix, uv);
  const worldToImage = (p: Vec2) => applyAffine(inverse, p);
  return {
    matrix,
    inverse,
    fit,
    worldBounds: boundsOfPoints(corners)!,
    imageToWorld,
    worldToImage,
    pixelToWorld: (px) => imageToWorld([px[0] / width, px[1] / height]),
    worldToPixel: (p) => {
      const uv = worldToImage(p);
      return [uv[0] * width, uv[1] * height];
    },
  };
}

/** True if (u, v) lies in the regular image range [0, 1]². */
export const isInsideImage = (uv: Vec2): boolean => uv[0] >= 0 && uv[0] <= 1 && uv[1] >= 0 && uv[1] <= 1;
