import { MeshBuilder } from '../meshBuilder';
import { addTube } from '../primitives';
import { createRandom } from '../random';
import type { Random } from '../random';
import type { MeshData, PartDef, TextureData, TextureGeneratorDef, Vec3, VegetationData } from '../types';
import type { NormalizedVegetationGeneration } from '../vegetationGeneration';
import { registerTextureRegenerator } from '../textureRegenerator';
import { addBentLeaf, fitCropMeshes, getCropBoundsRadius } from './crop';
import { createCarrotLeafTextures, createCarrotRootColorTexture, createCarrotRootTextures } from './cropTextures';

export interface CarrotOptions {
	seed?: number;
	height?: number;
	rootColor?: number;
	stemColor?: number;
	leafColor?: number;
}

export const DEFAULT_CARROT_HEIGHT = 0.4;
export const DEFAULT_CARROT_ROOT_COLOR = 0xf07a1e;
export const DEFAULT_CARROT_STEM_COLOR = 0x6cb83a;
export const DEFAULT_CARROT_LEAF_COLOR = 0x6cb83a;
const CARROT_ROOT_SINK = 0.15;

function regenerateCarrotRootTextureData( _existing: TextureData, generator: TextureGeneratorDef, color: number ): TextureData {

	if ( generator.type !== 'carrot-root' ) throw new Error( 'Carrot root texture cannot be regenerated' );
	return createCarrotRootColorTexture( generator.seed, color );

}

registerTextureRegenerator( 'carrot-root', regenerateCarrotRootTextureData );

interface CarrotDetail {
	rootCountMin: number;
	rootSegments: number;
	stemsPerRoot: number;
	stemSegments: number;
	leafColumns: number;
	leafRows: number;
}

const lodDetails: CarrotDetail[] = [
	{ rootCountMin: 2, rootSegments: 5, stemsPerRoot: 2, stemSegments: 4, leafColumns: 1, leafRows: 3 },
];

function shade( color: [ number, number, number ], factor: number ): [ number, number, number ] {

	return [ color[ 0 ] * factor, color[ 1 ] * factor, color[ 2 ] * factor ];

}

function addCarrotRoot( builder: MeshBuilder, center: Vec3, lean: Vec3, height: number, segments: number, color: [ number, number, number ], random: Random, uOffset: number, mirror: boolean ): void {

	const ringHeights = [ 0.2, 0.18, 0.12, 0, - 0.12, - 0.22, - 0.28 ];
	const ringRadii = [ 0.034, 0.056, 0.062, 0.05, 0.032, 0.013, 0.002 ];
	const uDirection = mirror ? - 1 : 1;
	const rings: number[][] = [];

	for ( let row = 0; row < ringHeights.length; row ++ ) {

		const t = row / ( ringHeights.length - 1 );
		const v = ( ringHeights[ 0 ]! - ringHeights[ row ]! ) / ( ringHeights[ 0 ]! - ( - 0.28 ) );
		const ring: number[] = [];
		let firstVertex: { position: Vec3; normal: Vec3; color: [ number, number, number ] } | null = null;
		const radiusJitter = random.range( 0.94, 1.06 );
		const ringY = height * ( ringHeights[ row ]! - CARROT_ROOT_SINK );

		for ( let segment = 0; segment < segments; segment ++ ) {

			const theta = segment / segments * Math.PI * 2;
			const angleJitter = random.range( - 0.035, 0.035 );
			const angle = theta + angleJitter;
			const radial = ringRadii[ row ]! * height * radiusJitter;
			const position: Vec3 = [
				center[ 0 ] + lean[ 0 ] * height * t + Math.cos( angle ) * radial,
				ringY,
				center[ 2 ] + lean[ 2 ] * height * t + Math.sin( angle ) * radial,
			];
			const normal: Vec3 = [ Math.cos( angle ), 0.28 + 0.2 * ( 1 - t ), Math.sin( angle ) ];
			const normalLength = Math.hypot( normal[ 0 ], normal[ 1 ], normal[ 2 ] );
			const vertexNormal: Vec3 = [ normal[ 0 ] / normalLength, normal[ 1 ] / normalLength, normal[ 2 ] / normalLength ];
			const vertexColor = shade( color, Math.min( 1, 0.84 + 0.12 * ( 1 - t ) + random.range( - 0.025, 0.025 ) ) );
			ring.push( builder.addVertex( position, vertexNormal, [ uOffset + uDirection * segment / segments, v ], vertexColor, 0 ) );
			if ( segment === 0 ) firstVertex = { position, normal: vertexNormal, color: vertexColor };

		}

		// 継ぎ目は segment 0 の属性を複製し、乱数を追加で引かない。
		const seam = firstVertex!;
		ring.push( builder.addVertex( seam.position, seam.normal, [ uOffset + uDirection, v ], seam.color, 0 ) );

		rings.push( ring );

	}

	const topCenter: Vec3 = [ center[ 0 ], height * ( 0.2 - CARROT_ROOT_SINK ), center[ 2 ] ];
	const capU = uOffset + uDirection * 0.5;
	const topIndex = builder.addVertex( topCenter, [ 0, 1, 0 ], [ capU, 0 ], shade( color, 0.94 ), 0 );
	const tip: Vec3 = [ center[ 0 ] + lean[ 0 ] * height, - height * ( 0.28 + CARROT_ROOT_SINK ), center[ 2 ] + lean[ 2 ] * height ];
	const tipIndex = builder.addVertex( tip, [ lean[ 0 ], - 1, lean[ 2 ] ], [ capU, 1 ], shade( color, 0.72 ), 0 );

	for ( let segment = 0; segment < segments; segment ++ ) {
		builder.addTriangle( topIndex, rings[ 0 ]![ segment + 1 ]!, rings[ 0 ]![ segment ]! );
	}

	for ( let row = 0; row < rings.length - 1; row ++ ) {
		for ( let segment = 0; segment < segments; segment ++ ) {

			const next = segment + 1;
			const a = rings[ row ]![ segment ]!;
			const b = rings[ row + 1 ]![ segment ]!;
			const c = rings[ row ]![ next ]!;
			const d = rings[ row + 1 ]![ next ]!;
			builder.addTriangle( a, c, b );
			builder.addTriangle( c, d, b );

		}
	}

	const lastRing = rings[ rings.length - 1 ]!;
	for ( let segment = 0; segment < segments; segment ++ ) {
		builder.addTriangle( lastRing[ segment ]!, lastRing[ segment + 1 ]!, tipIndex );
	}

}

function buildCarrotMesh(
	seed: number,
	height: number,
	rootColor: [ number, number, number ],
	stemColor: [ number, number, number ],
	detail: CarrotDetail,
): MeshData {

	const random = createRandom( seed );
	const rootUvRandom = createRandom( seed * 71 + 13 );
	const builder = new MeshBuilder();
	const rootPartIndex = 0;
	const stemPartIndex = 1;
	const leafPartIndex = 2;
	const rootCount = detail.rootCountMin + random.int( 0, 1 );
	const rootPhase = random.range( 0, Math.PI * 2 );
	const roots: { center: Vec3; angle: number }[] = [];

	builder.beginGroup( rootPartIndex );

	for ( let root = 0; root < rootCount; root ++ ) {

		const angle = rootPhase + root / rootCount * Math.PI * 2 + random.range( - 0.12, 0.12 );
		const uOffset = ( root / rootCount + rootUvRandom.range( - 0.06, 0.06 ) + 1 ) % 1;
		const mirror = root % 2 === 1;
		const radius = height * random.range( 0.148, 0.152 );
		const center: Vec3 = [ Math.cos( angle ) * radius, 0, Math.sin( angle ) * radius ];
		const lean: Vec3 = [ Math.cos( angle ) * random.range( 0.015, 0.025 ), 0, Math.sin( angle ) * random.range( 0.015, 0.025 ) ];
		roots.push( { center, angle } );
		addCarrotRoot( builder, center, lean, height, detail.rootSegments, rootColor, random, uOffset, mirror );

	}

	const leafBases: { base: Vec3; direction: Vec3; side: Vec3; length: number; width: number; curl: number }[] = [];

	builder.beginGroup( stemPartIndex );

	for ( const root of roots ) {

		for ( let stem = 0; stem < detail.stemsPerRoot; stem ++ ) {

			const fan = stem === 0 ? - 0.34 : 0.34;
			const angle = root.angle + fan + random.range( - 0.12, 0.12 );
			const radial: Vec3 = [ Math.cos( angle ), 0, Math.sin( angle ) ];
			const tangent: Vec3 = [ - Math.sin( angle ), 0, Math.cos( angle ) ];
			const opening = random.range( 6, 10 ) * Math.PI / 180;
			const length = height * random.range( 0.105, 0.13 );
			const horizontal = length * Math.sin( opening );
			const vertical = length * Math.cos( opening );
			const baseOffset = height * random.range( 0.005, 0.012 );
			const stemPathBase: Vec3 = [ root.center[ 0 ] + radial[ 0 ] * baseOffset, height * 0.2, root.center[ 2 ] + radial[ 2 ] * baseOffset ];
			const rootShoulder: Vec3 = [ stemPathBase[ 0 ], stemPathBase[ 1 ] - height * CARROT_ROOT_SINK, stemPathBase[ 2 ] ];
			const sway = height * random.range( 0.012, 0.022 ) * ( stem === 0 ? - 1 : 1 );
			const pointAt = ( t: number ): Vec3 => [
				stemPathBase[ 0 ] + radial[ 0 ] * horizontal * t + tangent[ 0 ] * sway * Math.sin( Math.PI * t ),
				stemPathBase[ 1 ] + vertical * t,
				stemPathBase[ 2 ] + radial[ 2 ] * horizontal * t + tangent[ 2 ] * sway * Math.sin( Math.PI * t ),
			];
			// 葉の板は茎の管の最後の区間と同じ向きに、管の先から始める。管はそのまま板の中へ少し伸ばし、
			// 板に描いた軸と同じ太さまで細らせて重ねる（管の平らな先や板の端が見えて、茎が途切れて見えた）。
			const leafStart = 0.48;
			const middle = pointAt( leafStart * 0.5 );
			const tip = pointAt( leafStart );
			const rawDirection: Vec3 = [ tip[ 0 ] - middle[ 0 ], tip[ 1 ] - middle[ 1 ], tip[ 2 ] - middle[ 2 ] ];
			const directionLength = Math.hypot( rawDirection[ 0 ], rawDirection[ 1 ], rawDirection[ 2 ] );
			const direction: Vec3 = [ rawDirection[ 0 ] / directionLength, rawDirection[ 1 ] / directionLength, rawDirection[ 2 ] / directionLength ];
			const overlap = height * 0.08;
			const tubeEnd: Vec3 = [ tip[ 0 ] + direction[ 0 ] * overlap, tip[ 1 ] + direction[ 1 ] * overlap, tip[ 2 ] + direction[ 2 ] * overlap ];
			const radius = height * random.range( 0.019, 0.022 ) * 0.4;
			// middle → tip → tubeEnd は一直線なので、tip の輪は置かない（形は同じで頂点を減らせる）。
			addTube( builder, [ rootShoulder, middle, tubeEnd ], [ radius, radius * 0.6, radius * 0.12 ], detail.stemSegments, { color: shade( stemColor, Math.min( 1, random.range( 0.96, 1.04 ) ) ), wind: ( t ) => t * 0.42, capEnd: true } );

			const side: Vec3 = tangent;
			const curl = random.range( 0.38, 0.62 );
			const leafLength = height * random.range( 0.4, 0.44 ) + vertical * 0.52;
			const overlapBase = tip;
			leafBases.push( { base: overlapBase, direction, side, length: leafLength, width: height * 0.26, curl } );

		}

	}

	builder.beginGroup( leafPartIndex );

	for ( const leaf of leafBases ) {

		const { base, direction, side, length, width, curl } = leaf;
		const cross: Vec3 = [
			direction[ 1 ] * side[ 2 ] - direction[ 2 ] * side[ 1 ],
			direction[ 2 ] * side[ 0 ] - direction[ 0 ] * side[ 2 ],
			direction[ 0 ] * side[ 1 ] - direction[ 1 ] * side[ 0 ],
		];
		const crossLength = Math.hypot( cross[ 0 ], cross[ 1 ], cross[ 2 ] );
		const secondSide: Vec3 = [ cross[ 0 ] / crossLength, cross[ 1 ] / crossLength, cross[ 2 ] / crossLength ];

		addBentLeaf( builder, {
			base,
			direction,
			side,
			length,
			width,
			curl,
			cup: 0.12,
			columns: detail.leafColumns,
			rows: detail.leafRows,
			uvRect: [ 0, 1, 1, 0 ],
			color: [ 1, 1, 1 ],
			normalBend: 0.45,
		}, leafPartIndex );
		addBentLeaf( builder, {
			base,
			direction,
			side: secondSide,
			length: length * random.range( 0.96, 1.04 ),
			width,
			curl: - curl * random.range( 0.82, 1.08 ),
			cup: 0.12,
			columns: detail.leafColumns,
			rows: detail.leafRows,
			uvRect: [ 0, 1, 1, 0 ],
			color: [ 1, 1, 1 ],
			normalBend: 0.45,
		}, leafPartIndex );

	}

	return builder.build();

}

export function generateCarrotData( options: CarrotOptions = {} ): VegetationData {

	const seed = options.seed ?? 1;
	const height = options.height ?? DEFAULT_CARROT_HEIGHT;
	const rootColor = options.rootColor ?? DEFAULT_CARROT_ROOT_COLOR;
	const stemColor = options.stemColor ?? DEFAULT_CARROT_STEM_COLOR;
	const leafColor = options.leafColor ?? DEFAULT_CARROT_LEAF_COLOR;

	if ( ! Number.isFinite( height ) || height <= 0 ) {
		throw new RangeError( 'Carrot height must be a positive finite number' );
	}

	const detail = lodDetails[ 0 ]!;
	const lod0 = buildCarrotMesh( seed, height, [ 1, 1, 1 ], [ 1, 1, 1 ], detail );
	// 葉カードの広がりを収めるため、株全体を少し低くする。
	fitCropMeshes( [ lod0 ], height * 0.95 );
	const leaf = createCarrotLeafTextures( seed );
	const root = createCarrotRootTextures( seed, rootColor );
	const parts: PartDef[] = [
		{
			name: 'root',
			defaultColor: rootColor,
			texture: 'root',
			normalTexture: 'rootNormal',
			colorizesTexture: true,
			roughness: 0.86,
			alphaTest: 0,
			doubleSided: false,
			flatShading: false,
		},
		{
			name: 'stem',
			defaultColor: stemColor,
			texture: null,
			roughness: 0.84,
			alphaTest: 0,
			doubleSided: false,
			flatShading: false,
		},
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
	];

	return {
		kind: 'carrot',
		parts,
		lods: [ lod0, lod0, lod0, lod0, lod0 ],
		collider: null,
		textures: { leaf: leaf.color, root: root.color, rootNormal: root.normal },
		textureGenerators: { root: { type: 'carrot-root', seed, size: root.color.width } },
		bounds: { radius: getCropBoundsRadius( lod0 ), height },
	};

}

export function normalizeCarrotGenerationOptions(
	options: CarrotOptions,
	colors: Record<string, number> = {},
): NormalizedVegetationGeneration<CarrotOptions> {

	const rootColor = colors.root ?? options.rootColor ?? DEFAULT_CARROT_ROOT_COLOR;
	const stemColor = colors.stem ?? options.stemColor ?? DEFAULT_CARROT_STEM_COLOR;
	const leafColor = colors.leaf ?? options.leafColor ?? DEFAULT_CARROT_LEAF_COLOR;
	return {
		options: { seed: options.seed, height: options.height ?? DEFAULT_CARROT_HEIGHT, rootColor, stemColor, leafColor },
		colors: { root: rootColor, stem: stemColor, leaf: leafColor },
	};

}
