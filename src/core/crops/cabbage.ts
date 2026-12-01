import { MeshBuilder } from '../meshBuilder';
import { createRandom } from '../random';
import type { MeshData, PartDef, Vec3, VegetationData } from '../types';
import type { NormalizedVegetationGeneration } from '../vegetationGeneration';
import { fitCropMeshes, getCropBoundsRadius } from './crop';
import type { BentLeaf } from './crop';
import { createCabbageHeadTextures, createCabbageLeafTextures } from './cropTextures';

export interface CabbageOptions {
	seed?: number;
	height?: number;
	leafColor?: number;
	headColor?: number;
}

export const DEFAULT_CABBAGE_HEIGHT = 0.3;
// 実物のキャベツ（畑の写真）: 外葉は白っぽい粉をふいた青緑、結球は淡い黄緑。
export const DEFAULT_CABBAGE_LEAF_COLOR = 0x86b8a0;
export const DEFAULT_CABBAGE_HEAD_COLOR = 0xd6eb9c;

interface CabbageDetail {
	innerLeaves: number;
	outerLeaves: number;
	innerColumns: number;
	innerRows: number;
	outerColumns: number;
	outerRows: number;
	headSegments: number;
	headRows: number;
}

const lodDetails: CabbageDetail[] = [
	{ innerLeaves: 6, outerLeaves: 8, innerColumns: 3, innerRows: 5, outerColumns: 4, outerRows: 4, headSegments: 12, headRows: 5 },
];

function multiplyColor( color: [ number, number, number ], factor: number ): [ number, number, number ] {

	return [ color[ 0 ] * factor, color[ 1 ] * factor, color[ 2 ] * factor ];

}

function crossVectors( a: Vec3, b: Vec3 ): Vec3 {

	return [ a[ 1 ] * b[ 2 ] - a[ 2 ] * b[ 1 ], a[ 2 ] * b[ 0 ] - a[ 0 ] * b[ 2 ], a[ 0 ] * b[ 1 ] - a[ 1 ] * b[ 0 ] ];

}

function normalizeVector( vector: Vec3 ): Vec3 {

	const length = Math.hypot( vector[ 0 ], vector[ 1 ], vector[ 2 ] );
	return length > 0 ? [ vector[ 0 ] / length, vector[ 1 ] / length, vector[ 2 ] / length ] : [ 0, 1, 0 ];

}

function smoothstep( edge0: number, edge1: number, value: number ): number {

	const t = Math.max( 0, Math.min( 1, ( value - edge0 ) / ( edge1 - edge0 ) ) );
	return t * t * ( 3 - 2 * t );

}

function addInnerCabbageLeaf( builder: MeshBuilder, leaf: BentLeaf, center: Vec3, radius: Vec3, angle: number, leafIndex: number, partIndex: number, twist: number, verticalSpan: number ): void {

	builder.beginGroup( partIndex );
	const [ u0, v0, u1, v1 ] = leaf.uvRect;
	const averageRadius = ( radius[ 0 ] + radius[ 2 ] ) * 0.5;
	const angularSpan = 1.65 + leaf.width / averageRadius * 0.045;
	const indices: number[][] = [];

	for ( let row = 0; row <= leaf.rows; row ++ ) {

		const t = row / leaf.rows;
		const vertical = - 0.82 + t * verticalSpan;
		const horizontal = Math.sqrt( Math.max( 0, 1 - vertical * vertical ) );
		// 結球に沿って立ち上がり、先は少し外へ開く。
		const rowScale = 1.055 + Math.abs( leaf.curl ) * 0.08 * t * t * t;
		const v = v0 + ( v1 - v0 ) * t;
		const rowIndices: number[] = [];

		for ( let column = 0; column <= leaf.columns; column ++ ) {

			const s = column / leaf.columns - 0.5;
			const leafAngle = angle + s * angularSpan + twist * t;
			// 瓦のように、葉の片側の縁を内側・反対側の縁を外側にずらし、隣の葉の上に重ねる（輪の最後と最初の葉も交差しない）。
			const shellScale = rowScale + ( s + 0.5 ) * ( 0.07 + 0.12 * t * t * t );
			const position: Vec3 = [
				center[ 0 ] + Math.cos( leafAngle ) * radius[ 0 ] * horizontal * shellScale,
				center[ 1 ] + vertical * radius[ 1 ] * shellScale,
				center[ 2 ] + Math.sin( leafAngle ) * radius[ 2 ] * horizontal * shellScale,
			];
			const normal = normalizeVector( [
				( position[ 0 ] - center[ 0 ] ) / ( radius[ 0 ] * radius[ 0 ] ),
				( position[ 1 ] - center[ 1 ] ) / ( radius[ 1 ] * radius[ 1 ] ),
				( position[ 2 ] - center[ 2 ] ) / ( radius[ 2 ] * radius[ 2 ] ),
			] );
			rowIndices.push( builder.addVertex( position, normal, [ u0 + ( u1 - u0 ) * column / leaf.columns, v ], leaf.color, t ) );

		}

		indices.push( rowIndices );

	}

	for ( let row = 0; row < leaf.rows; row ++ ) {
		for ( let column = 0; column < leaf.columns; column ++ ) {

			const a = indices[ row ]![ column ]!;
			const b = indices[ row + 1 ]![ column ]!;
			const c = indices[ row ]![ column + 1 ]!;
			const d = indices[ row + 1 ]![ column + 1 ]!;
			builder.addTriangle( a, b, c );
			builder.addTriangle( b, d, c );

		}
	}

}

function addOuterCabbageLeaf( builder: MeshBuilder, leaf: BentLeaf, partIndex: number, layerLift: number ): void {

	builder.beginGroup( partIndex );
	const [ u0, v0, u1, v1 ] = leaf.uvRect;
	const radialDirection = normalizeVector( [ leaf.direction[ 0 ], 0, leaf.direction[ 2 ] ] );
	const ripplePhase = Math.atan2( leaf.base[ 2 ], leaf.base[ 0 ] ) * 0.45 + leaf.curl;
	const indices: number[][] = [];

	for ( let row = 0; row <= leaf.rows; row ++ ) {

		const t = row / leaf.rows;
		const angle = leaf.curl * t;
		const eased = t * t * ( 3 - 2 * t );
		const easingSlope = 6 * t * ( 1 - t );
		const bell = Math.sin( Math.PI * t );
		const climb = t * ( 1 - t ) * ( 1 - t );
		const climbSlope = 1 - 4 * t + 3 * t * t;
		const horizontal = Math.hypot( leaf.direction[ 0 ], leaf.direction[ 2 ] );
		const forward = leaf.length * ( horizontal * Math.sin( angle ) + leaf.direction[ 1 ] * ( 1 - Math.cos( angle ) ) ) / leaf.curl;
		// 上の段の葉は先も少し浮かせ、下の段の葉の先に重ねる（地面の近くで交差しない）。
		const vertical = leaf.base[ 1 ] * ( 1 - eased ) + leaf.length * ( ( 0.12 + layerLift ) * bell * bell + 0.06 * climb + layerLift * 0.12 * eased );
		const verticalSlope = - leaf.base[ 1 ] * easingSlope + leaf.length * ( ( 0.12 + layerLift ) * Math.PI * Math.sin( Math.PI * 2 * t ) + 0.06 * climbSlope + layerLift * 0.12 * easingSlope );
		// 外葉の縁は長さ方向に 3〜4 周期うねらせる。
		const edgeRipple = Math.sin( Math.PI * 2 * ( t * 3.5 ) + ripplePhase ) * Math.sin( Math.PI * t );
		const edgeWave = leaf.length * 0.045 * edgeRipple;
		const forwardSlope = leaf.length * ( horizontal * Math.cos( angle ) + leaf.direction[ 1 ] * Math.sin( angle ) );
		const tangent = normalizeVector( [ radialDirection[ 0 ] * forwardSlope, verticalSlope, radialDirection[ 2 ] * forwardSlope ] );
		const geometricNormal = normalizeVector( crossVectors( tangent, leaf.side ) );
		const normal = normalizeVector( [
			geometricNormal[ 0 ] * ( 1 - leaf.normalBend ),
			geometricNormal[ 1 ] * ( 1 - leaf.normalBend ) + leaf.normalBend,
			geometricNormal[ 2 ] * ( 1 - leaf.normalBend ),
		] );
		const center: Vec3 = [
			leaf.base[ 0 ] + radialDirection[ 0 ] * forward,
			vertical,
			leaf.base[ 2 ] + radialDirection[ 2 ] * forward,
		];
		const v = v0 + ( v1 - v0 ) * t;
		// 板の幅は一定にし、葉の輪郭はテクスチャで出す。板を葉の形に絞ると、テクスチャの葉の左右が板の縁で切れた。
		// 付け根だけ細くして、中心へ寄せた隣の外葉と付け根で交差しないようにする（葉の付け根はテクスチャでも細い）。
		const widthScale = 0.92 * Math.sqrt( Math.min( 1, 0.15 + t / 0.35 ) ) * ( 1 + edgeRipple * 0.11 );
		const rowIndices: number[] = [];

		for ( let column = 0; column <= leaf.columns; column ++ ) {

			const s = column / leaf.columns - 0.5;
			const position: Vec3 = [
				center[ 0 ] + leaf.side[ 0 ] * leaf.width * s * widthScale + normal[ 0 ] * leaf.cup * leaf.width * s * s * widthScale,
				center[ 1 ] + leaf.side[ 1 ] * leaf.width * s * widthScale + normal[ 1 ] * leaf.cup * leaf.width * s * s * widthScale + edgeWave * Math.pow( Math.abs( s ) * 2, 1.5 ),
				center[ 2 ] + leaf.side[ 2 ] * leaf.width * s * widthScale + normal[ 2 ] * leaf.cup * leaf.width * s * s * widthScale,
			];
			rowIndices.push( builder.addVertex( position, normal, [ u0 + ( u1 - u0 ) * column / leaf.columns, v ], leaf.color, t ) );

		}

		indices.push( rowIndices );

	}

	for ( let row = 0; row < leaf.rows; row ++ ) {
		for ( let column = 0; column < leaf.columns; column ++ ) {

			const a = indices[ row ]![ column ]!;
			const b = indices[ row + 1 ]![ column ]!;
			const c = indices[ row ]![ column + 1 ]!;
			const d = indices[ row + 1 ]![ column + 1 ]!;
			builder.addTriangle( a, b, c );
			builder.addTriangle( b, d, c );

		}
	}

}

function addEllipsoid( builder: MeshBuilder, center: Vec3, radius: Vec3, segments: number, ringAngles: number[], color: [ number, number, number ] ): void {

	const rings: number[][] = [];

	for ( const angle of ringAngles ) {

		const ring: number[] = [];
		const ringRadius = Math.cos( angle );
		const y = center[ 1 ] + Math.sin( angle ) * radius[ 1 ];
		const shade = 0.82 + 0.12 * ( Math.sin( angle ) + 1 ) * 0.5;

		for ( let segment = 0; segment <= segments; segment ++ ) {

			const theta = segment / segments * Math.PI * 2;
			const normal = [ Math.cos( theta ) * ringRadius / radius[ 0 ], Math.sin( angle ) / radius[ 1 ], Math.sin( theta ) * ringRadius / radius[ 2 ] ] as Vec3;
			const normalLength = Math.hypot( normal[ 0 ], normal[ 1 ], normal[ 2 ] );
			const position: Vec3 = [ center[ 0 ] + Math.cos( theta ) * ringRadius * radius[ 0 ], y, center[ 2 ] + Math.sin( theta ) * ringRadius * radius[ 2 ] ];
			const vertexColor = multiplyColor( color, shade * ( 0.93 + 0.07 * Math.max( 0, normal[ 1 ] / normalLength ) ) );
			ring.push( builder.addVertex( position, [ normal[ 0 ] / normalLength, normal[ 1 ] / normalLength, normal[ 2 ] / normalLength ], [ segment / segments, angle / Math.PI + 0.5 ], vertexColor, 0 ) );

		}

		rings.push( ring );

	}

	const bottom = builder.addVertex( [ center[ 0 ], center[ 1 ] - radius[ 1 ], center[ 2 ] ], [ 0, - 1, 0 ], [ 0.5, 0 ], multiplyColor( color, 0.76 ), 0 );
	const top = builder.addVertex( [ center[ 0 ], center[ 1 ] + radius[ 1 ], center[ 2 ] ], [ 0, 1, 0 ], [ 0.5, 1 ], multiplyColor( color, 1 ), 0 );

	for ( let segment = 0; segment < segments; segment ++ ) {
		builder.addTriangle( bottom, rings[ 0 ]![ segment ]!, rings[ 0 ]![ segment + 1 ]! );
	}

	for ( let row = 0; row < rings.length - 1; row ++ ) {
		for ( let segment = 0; segment < segments; segment ++ ) {

			const next = segment + 1;
			const a = rings[ row ]![ segment ]!;
			const b = rings[ row + 1 ]![ segment ]!;
			const c = rings[ row ]![ next ]!;
			const d = rings[ row + 1 ]![ next ]!;
			builder.addTriangle( a, b, c );
			builder.addTriangle( b, d, c );

		}
	}

	for ( let segment = 0; segment < segments; segment ++ ) {
		builder.addTriangle( top, rings[ rings.length - 1 ]![ segment + 1 ]!, rings[ rings.length - 1 ]![ segment ]! );
	}

}

function buildCabbageMesh( seed: number, height: number, detail: CabbageDetail ): MeshData {

	const random = createRandom( seed );
	const builder = new MeshBuilder();
	const innerPhase = random.range( 0, Math.PI * 2 );
	const outerPhase = innerPhase + Math.PI / 6 + random.range( - 0.04, 0.04 );
	const headCenter: Vec3 = [ random.range( - 0.012, 0.012 ) * height, height * 0.37, random.range( - 0.012, 0.012 ) * height ];
	const headRadii: Vec3 = [ height * 0.47, height * 0.376, height * 0.47 ];
	const leafPartIndex = 0;
	const headPartIndex = 1;
	const headRings = [ - 1.2, - 0.62, - 0.02, 0.6, 1.2 ];

	builder.beginGroup( headPartIndex );
	addEllipsoid( builder, headCenter, headRadii, detail.headSegments, headRings.slice( 0, detail.headRows ), [ 1, 1, 1 ] );

	for ( let ring = 0; ring < 2; ring ++ ) {

		const count = ring === 0 ? detail.innerLeaves : detail.outerLeaves;
		const phase = ring === 0 ? innerPhase : outerPhase;

		for ( let index = 0; index < count; index ++ ) {

			const angleJitter = random.range( ring === 0 ? - 0.04 : - 0.13, ring === 0 ? 0.04 : 0.13 );
			const angle = phase + index / count * Math.PI * 2 + ( ring === 0 ? 0 : angleJitter );
			const outerLayer = index % 2;
			const radial = ring === 0 ? random.range( 0.34, 0.36 ) : random.range( 0.39 + outerLayer * 0.04, 0.41 + outerLayer * 0.04 );
			const rise = ring === 0 ? random.range( 0.78, 0.87 ) : random.range( 0.69, 0.76 );
			const baseHeight = random.range( 0.02, 0.04 );
			const innerTwist = ring === 0 ? random.range( - 0.03, 0.03 ) : 0;
			const innerVerticalSpan = ring === 0 ? random.range( 1.37, 1.41 ) : 1.16;
			const horizontal = Math.sqrt( 1 - rise * rise );
			const direction: Vec3 = [ Math.cos( angle ) * horizontal, rise, Math.sin( angle ) * horizontal ];
			const side: Vec3 = [ Math.sin( angle ), 0, - Math.cos( angle ) ];
			const leaf: BentLeaf = {
				base: [ Math.cos( angle ) * radial * height, height * ( ring === 0 ? baseHeight : 0.07 + outerLayer * 0.13 + random.range( 0, 0.003 ) ), Math.sin( angle ) * radial * height ],
				direction,
				side,
				length: height * ( ring === 0 ? random.range( 0.66, 0.74 ) : random.range( 0.98, 1.06 ) + outerLayer * 0.06 ),
				width: height * ( ring === 0 ? random.range( 0.98, 1.14 ) : random.range( 1.0, 1.06 ) ),
				curl: ring === 0 ? random.range( - 2.4, - 1.4 ) : random.range( 1.55, 1.95 ),
				cup: ring === 0 ? random.range( 1.1, 1.25 ) : random.range( 0.3, 0.42 ),
				edgeLight: ring === 0 ? 0.18 : 0.12,
				columns: ring === 0 ? detail.innerColumns : detail.outerColumns,
				rows: ring === 0 ? detail.innerRows : detail.outerRows,
				uvRect: [ 0, 0, 1, 1 ],
				// 結球を包む葉は結球に近い淡い黄緑寄り、外葉は青緑のまま。
				color: ring === 0 ? [ 1, 1, 0.78 ] : [ 0.84, 0.92, 0.88 ],
				normalBend: ring === 0 ? 0.55 : random.range( 0.24, 0.36 ),
			};
			if ( ring === 0 ) addInnerCabbageLeaf( builder, leaf, headCenter, headRadii, angle, index, leafPartIndex, innerTwist, innerVerticalSpan );
			// 外葉は 1 枚おきに少し高く持ち上げ、隣の葉の上に重ねる（交差しない）。
			else addOuterCabbageLeaf( builder, leaf, leafPartIndex, outerLayer * 0.2 );

		}

	}

	return builder.build();

}

export function generateCabbageData( options: CabbageOptions = {} ): VegetationData {

	const seed = options.seed ?? 1;
	const height = options.height ?? DEFAULT_CABBAGE_HEIGHT;
	const leafColor = options.leafColor ?? DEFAULT_CABBAGE_LEAF_COLOR;
	const headColor = options.headColor ?? DEFAULT_CABBAGE_HEAD_COLOR;

	if ( ! Number.isFinite( height ) || height <= 0 ) {
		throw new RangeError( 'Cabbage height must be a positive finite number' );
	}

	const detail = lodDetails[ 0 ]!;
	const lod0 = buildCabbageMesh( seed, height, detail );
	fitCropMeshes( [ lod0 ], height );
	const leaf = createCabbageLeafTextures( seed );
	const head = createCabbageHeadTextures( seed );
	const parts: PartDef[] = [
		{
			name: 'leaf',
			defaultColor: leafColor,
			texture: 'leaf',
			roughness: 0.82,
			alphaTest: 0.45,
			upNormalCards: true,
			doubleSided: false,
			flatShading: false,
		},
		{
			name: 'head',
			defaultColor: headColor,
			texture: 'head',
			roughness: 0.78,
			alphaTest: 0,
			doubleSided: false,
			flatShading: false,
		},
	];

	return {
		kind: 'cabbage',
		parts,
		lods: [ lod0, lod0, lod0, lod0, lod0 ],
		collider: null,
		textures: { leaf: leaf.color, head: head.color },
		bounds: { radius: getCropBoundsRadius( lod0 ), height },
	};

}

export function normalizeCabbageGenerationOptions(
	options: CabbageOptions,
	colors: Record<string, number> = {},
): NormalizedVegetationGeneration<CabbageOptions> {

	const leafColor = colors.leaf ?? options.leafColor ?? DEFAULT_CABBAGE_LEAF_COLOR;
	const headColor = colors.head ?? options.headColor ?? DEFAULT_CABBAGE_HEAD_COLOR;
	return {
		options: { seed: options.seed, height: options.height ?? DEFAULT_CABBAGE_HEIGHT, leafColor, headColor },
		colors: { leaf: leafColor, head: headColor },
	};

}
