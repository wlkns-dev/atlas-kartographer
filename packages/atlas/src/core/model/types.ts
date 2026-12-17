/**
 * @module core/model/types
 * TypeScript types of the Atlas data formats (schema version 1).
 * Must match `formats.ts`; contract tests check examples against both.
 * @since 0.1.0
 */

import type { Placement } from "../coords/placement.js";
import type { Geometry, GeometryType, PolygonGeometry } from "../geometry/types.js";
import type { Rect, Vec2 } from "../geometry/vec.js";

export type Metadata = Readonly<Record<string, unknown>>;

export interface StyleProps {
  readonly marker?: {
    readonly shape?: "circle" | "square" | "diamond" | "pin" | "icon";
    readonly size?: number;
    readonly fill?: string;
    readonly stroke?: string;
    readonly strokeWidth?: number;
    readonly icon?: string;
    readonly opacity?: number;
  };
  readonly line?: {
    readonly stroke?: string;
    readonly width?: number;
    readonly dash?: readonly number[];
    readonly opacity?: number;
    readonly cap?: "butt" | "round" | "square";
    readonly join?: "miter" | "round" | "bevel";
  };
  readonly fill?: { readonly color?: string; readonly opacity?: number };
  readonly label?: {
    readonly show?: "always" | "hover" | "never";
    readonly font?: string;
    readonly size?: number;
    readonly weight?: number | string;
    readonly color?: string;
    readonly halo?: string;
    readonly offset?: Vec2;
  };
}

export interface Style extends StyleProps {
  readonly states?: Readonly<Record<string, StyleProps>>;
}

/** Named style (id from `project.styles`) or inline style. */
export type StyleRef = string | Style;

export interface MapReference {
  readonly id: string;
  /** Project-relative path of the map file. */
  readonly file: string;
}

export interface ObjectTypeDefinition {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly geometry: readonly GeometryType[];
  readonly defaultLayer?: string;
  readonly style?: StyleRef;
  readonly metadata?: Metadata;
}

export interface AreaTypeDefinition {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly style?: StyleRef;
  readonly metadata?: Metadata;
}

export interface ProjectDefinition {
  readonly $schema?: string;
  readonly schemaVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly maps: readonly MapReference[];
  readonly objectTypes?: readonly ObjectTypeDefinition[];
  readonly areaTypes?: readonly AreaTypeDefinition[];
  readonly styles?: Readonly<Record<string, Style>>;
  readonly metadata?: Metadata;
}

export interface RegionBackground {
  readonly asset: string;
  readonly width: number;
  readonly height: number;
  readonly opacity?: number;
  readonly placement: Placement;
}

export interface Region {
  readonly id: string;
  readonly name: string;
  readonly bounds: Rect;
  readonly background?: RegionBackground;
  readonly metadata?: Metadata;
}

export interface Layer {
  readonly id: string;
  readonly name: string;
  readonly order: number;
  readonly visible?: boolean;
  readonly metadata?: Metadata;
}

export interface Link {
  readonly rel: string;
  readonly map?: string;
  readonly object?: string;
  readonly area?: string;
}

export interface Lifecycle {
  readonly createdAt?: number;
  readonly expiresAt?: number;
}

export interface MapObject {
  readonly id: string;
  readonly type: string;
  readonly name: string;
  readonly geometry: Geometry;
  readonly layer?: string;
  readonly region?: string;
  readonly label?: string | null;
  readonly style?: StyleRef;
  readonly visible?: boolean;
  readonly interactive?: boolean;
  readonly state?: string | null;
  readonly lifecycle?: Lifecycle;
  readonly links?: readonly Link[];
  readonly metadata?: Metadata;
}

export interface Area {
  readonly id: string;
  readonly type: string;
  readonly name: string;
  readonly geometry: PolygonGeometry;
  readonly visible?: boolean;
  readonly style?: StyleRef;
  readonly metadata?: Metadata;
}

export interface MapDefinition {
  readonly $schema?: string;
  readonly schemaVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly bounds: Rect;
  readonly parent?: { readonly map: string; readonly object?: string };
  readonly regions: readonly Region[];
  readonly layers: readonly Layer[];
  readonly objects: readonly MapObject[];
  readonly areas: readonly Area[];
  readonly metadata?: Metadata;
}

/** A project definition together with its loaded maps. */
export interface ProjectState {
  readonly project: ProjectDefinition;
  readonly maps: readonly MapDefinition[];
}

export interface ObjectOverride {
  readonly visible?: boolean;
  readonly interactive?: boolean;
  readonly state?: string | null;
  readonly style?: StyleRef;
}

export interface MapRuntimeState {
  readonly objects?: readonly MapObject[];
  readonly overrides?: Readonly<Record<string, ObjectOverride>>;
  readonly layers?: Readonly<Record<string, { readonly visible?: boolean }>>;
}

export interface RuntimeState {
  readonly schemaVersion: 1;
  readonly kind: "atlas-runtime-state";
  readonly maps: Readonly<Record<string, MapRuntimeState>>;
}
