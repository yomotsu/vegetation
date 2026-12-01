import { MeshBuilder } from '../meshBuilder';
import { addTube } from '../primitives';
import { createRandom } from '../random';
import type { Random } from '../random';
import type { MeshData, PartDef, Vec3, VegetationData } from '../types';
import type { NormalizedVegetationGeneration } from '../vegetationGeneration';
import { addBentLeaf, fitCropMeshes, getCropBoundsRadius } from './crop';
import { createPumpkinLeafTextures } from './cropTextures';

export interface PumpkinOptions {
	seed?: number;
	height?: number;
	fruitColor?: number;
	stalkColor?: number;
	vineColor?: number;
	leafColor?: number;
}

export const DEFAULT_PUMPKIN_HEIGHT = 0.45;
export const DEFAULT_PUMPKIN_FRUIT_COLOR = 0xf08a24;
export const DEFAULT_PUMPKIN_STALK_COLOR = 0xb0a040;
export const DEFAULT_PUMPKIN_VINE_COLOR = 0xa8c23a;
export const DEFAULT_PUMPKIN_LEAF_COLOR = 0xa8c23a;

interface PumpkinDetail {
	vinePoints: number;
	vineSides: number;
	leafCount: number;
	leafColumns: number;
	leafRows: number;
}

const lodDetails: PumpkinDetail[] = [
	{ vinePoints: 32, vineSides: 3, leafCount: 5, leafColumns: 1, leafRows: 3 },
];

const PUMPKIN_CURVE_STEPS = 6;
const PUMPKIN_LEAF_ROOT_PROGRESS = 0.375;
// 実の上面の中心（ヘタの付け根）の高さ。縦の半径に対する比で、1 なら実のてっぺん。
const PUMPKIN_TOP_DIMPLE = 0.7;
// 実を横から見た輪郭（高さの比, 半径の比）。実物のカボチャのように、側面はほぼまっすぐで肩が高く丸く、
// 上面はヘタに向かってくぼむ（最後の輪は肩より内側・低い位置に戻る）。
const PUMPKIN_FRUIT_PROFILE: readonly [ number, number ][] = [ [ 0.03, 0.32 ], [ 0.14, 0.75 ], [ 0.36, 0.97 ], [ 0.62, 0.99 ], [ 0.85, 0.86 ], [ 0.96, 0.58 ], [ 0.93, 0.28 ] ];
const PUMPKIN_FRUIT_RADIUS_XZ = 0.365;
const PUMPKIN_FRUIT_RADIUS_Y = 0.245;

function scaleColor( color: [ number, number, number ], factor: number ): [ number, number, number ] {

	return [ color[ 0 ] * factor, color[ 1 ] * factor, color[ 2 ] * factor ];

}

interface PumpkinVine {
	points: Vec3[];
	fruitLeafBases: Vec3[];
	fruitLeafTurn: number;
	rootDirection: Vec3;
}

interface PumpkinLeafPlacement {
	petioleTip: Vec3;
	direction: Vec3;
	side: Vec3;
	length: number;
	width: number;
	curl: number;
	cup: number;
}

function getPumpkinLeafCircle( placement: PumpkinLeafPlacement ): { x: number; z: number; radius: number } {

	return {
		x: placement.petioleTip[ 0 ] + placement.direction[ 0 ] * placement.length * ( 0.5 - PUMPKIN_LEAF_ROOT_PROGRESS ),
		z: placement.petioleTip[ 2 ] + placement.direction[ 2 ] * placement.length * ( 0.5 - PUMPKIN_LEAF_ROOT_PROGRESS ),
		radius: Math.max( placement.length, placement.width ) * 0.5,
	};

}

function isPumpkinLeafCircleClear( placement: PumpkinLeafPlacement, existing: PumpkinLeafPlacement[], foliageScale: number ): boolean {

	const circle = getPumpkinLeafCircle( placement );

	for ( const other of existing ) {

		const otherCircle = getPumpkinLeafCircle( other );
		const overlap = circle.radius + otherCircle.radius - Math.hypot( circle.x - otherCircle.x, circle.z - otherCircle.z );
		if ( overlap > foliageScale * 0.02 ) return false;

	}

	return true;

}

function crossVector( a: Vec3, b: Vec3 ): Vec3 {

	return [ a[ 1 ] * b[ 2 ] - a[ 2 ] * b[ 1 ], a[ 2 ] * b[ 0 ] - a[ 0 ] * b[ 2 ], a[ 0 ] * b[ 1 ] - a[ 1 ] * b[ 0 ] ];

}

function normalizeVector( vector: Vec3 ): Vec3 {

	const length = Math.hypot( vector[ 0 ], vector[ 1 ], vector[ 2 ] );
	return [ vector[ 0 ] / length, vector[ 1 ] / length, vector[ 2 ] / length ];

}

// 線分が三角形を貫くか（Möller–Trumbore）。
function segmentHitsTriangle( start: Vec3, end: Vec3, a: Vec3, b: Vec3, c: Vec3 ): boolean {

	const direction: Vec3 = [ end[ 0 ] - start[ 0 ], end[ 1 ] - start[ 1 ], end[ 2 ] - start[ 2 ] ];
	const edge1: Vec3 = [ b[ 0 ] - a[ 0 ], b[ 1 ] - a[ 1 ], b[ 2 ] - a[ 2 ] ];
	const edge2: Vec3 = [ c[ 0 ] - a[ 0 ], c[ 1 ] - a[ 1 ], c[ 2 ] - a[ 2 ] ];
	const h = crossVector( direction, edge2 );
	const determinant = edge1[ 0 ] * h[ 0 ] + edge1[ 1 ] * h[ 1 ] + edge1[ 2 ] * h[ 2 ];
	if ( Math.abs( determinant ) < 1e-12 ) return false;
	const inverse = 1 / determinant;
	const offset: Vec3 = [ start[ 0 ] - a[ 0 ], start[ 1 ] - a[ 1 ], start[ 2 ] - a[ 2 ] ];
	const u = ( offset[ 0 ] * h[ 0 ] + offset[ 1 ] * h[ 1 ] + offset[ 2 ] * h[ 2 ] ) * inverse;
	if ( u < 0 || u > 1 ) return false;
	const q = crossVector( offset, edge1 );
	const v = ( direction[ 0 ] * q[ 0 ] + direction[ 1 ] * q[ 1 ] + direction[ 2 ] * q[ 2 ] ) * inverse;
	if ( v < 0 || u + v > 1 ) return false;
	const t = ( edge2[ 0 ] * q[ 0 ] + edge2[ 1 ] * q[ 1 ] + edge2[ 2 ] * q[ 2 ] ) * inverse;
	return t >= 0 && t <= 1;

}

// 置けなければ、向きを少しずつ回し、傾きを弱めて置き直す。
function placePumpkinLeaf( place: ( angleOffset: number, tiltScale: number ) => PumpkinLeafPlacement ): PumpkinLeafPlacement {

	let lastError: unknown = null;

	for ( const tiltScale of [ 1, 0.5, 0 ] ) {
		for ( const angleOffset of [ 0, 0.25, - 0.25, 0.5, - 0.5, 0.8, - 0.8 ] ) {

			try {
				return place( angleOffset, tiltScale );
			} catch ( error ) {
				lastError = error;
			}

		}
	}

	throw lastError;

}

function distanceToSegment( point: Vec3, start: Vec3, end: Vec3 ): number {

	const segment: Vec3 = [ end[ 0 ] - start[ 0 ], end[ 1 ] - start[ 1 ], end[ 2 ] - start[ 2 ] ];
	const lengthSquared = segment[ 0 ] * segment[ 0 ] + segment[ 1 ] * segment[ 1 ] + segment[ 2 ] * segment[ 2 ];
	const projection = lengthSquared > 0 ? Math.max( 0, Math.min( 1, ( ( point[ 0 ] - start[ 0 ] ) * segment[ 0 ] + ( point[ 1 ] - start[ 1 ] ) * segment[ 1 ] + ( point[ 2 ] - start[ 2 ] ) * segment[ 2 ] ) / lengthSquared ) ) : 0;
	const closest: Vec3 = [ start[ 0 ] + segment[ 0 ] * projection, start[ 1 ] + segment[ 1 ] * projection, start[ 2 ] + segment[ 2 ] * projection ];

	return Math.hypot( point[ 0 ] - closest[ 0 ], point[ 1 ] - closest[ 1 ], point[ 2 ] - closest[ 2 ] );

}

function createPumpkinLeafPlacement(
	base: Vec3,
	leafAngle: number,
	petioleAngle: number,
	petioleLength: number,
	petioleLift: number,
	leafLength: number,
	leafWidth: number,
	curl: number,
	cup: number,
	fruitCenter: Vec3,
	fruitHeight: number,
	foliageScale: number,
	vinePoints: Vec3[],
	existingLeaves: PumpkinLeafPlacement[],
	allowFruitRimOverlap: boolean,
	pitch = 0,
	roll = 0,
): PumpkinLeafPlacement {

	const leafX = Math.cos( leafAngle );
	const leafZ = Math.sin( leafAngle );
	const petioleX = Math.cos( petioleAngle );
	const petioleZ = Math.sin( petioleAngle );
	// cross( direction, side ) が上を向く向きにそろえる。
	const petioleTip: Vec3 = [
		base[ 0 ] + petioleX * petioleLength,
		base[ 1 ] + petioleLift,
		base[ 2 ] + petioleZ * petioleLength,
	];
	const placement: PumpkinLeafPlacement = {
		petioleTip,
		// 葉ごとに少しだけ前後（pitch）・左右（roll）へ傾ける。全部水平だと板を並べたように見えた。
		direction: normalizeVector( [ leafX * Math.cos( pitch ), Math.sin( pitch ), leafZ * Math.cos( pitch ) ] ),
		side: normalizeVector( [ leafZ * Math.cos( roll ), Math.sin( roll ), - leafX * Math.cos( roll ) ] ),
		length: leafLength,
		width: leafWidth,
		curl,
		cup,
	};
	const fruitRadiusX = fruitHeight * PUMPKIN_FRUIT_RADIUS_XZ;
	const fruitRadiusY = fruitHeight * PUMPKIN_FRUIT_RADIUS_Y;
	const fruitRadiusZ = fruitHeight * PUMPKIN_FRUIT_RADIUS_XZ;
	const fruitBottom = fruitCenter[ 1 ] - fruitRadiusY;
	// 実の下の縁に葉が少しかぶってよい高さ（地面からの高さで決める。実を平たくしても葉の置き場が変わらないように）。
	const fruitRimHeight = fruitHeight * 0.16;
	const vineClearance = foliageScale * 0.018;
	const samples = [ 0, 0.1, 0.18, 0.28, PUMPKIN_LEAF_ROOT_PROGRESS, 0.5, 0.7, 0.88, 1 ];
	const getCurve = ( t: number ): { distance: number; height: number } => {
		const angle = curl * t;
		return {
			distance: Math.abs( curl ) <= 1e-8 ? leafLength * t : leafLength * Math.sin( angle ) / curl,
			height: Math.abs( curl ) <= 1e-8 ? 0 : - leafLength * ( 1 - Math.cos( angle ) ) / curl,
		};
	};
	const rootCurve = getCurve( PUMPKIN_LEAF_ROOT_PROGRESS );

	if ( ! isPumpkinLeafCircleClear( placement, existingLeaves, foliageScale ) ) {
		throw new RangeError( 'かぼちゃの葉同士が重なります' );
	}

	const leafNormal = normalizeVector( crossVector( placement.direction, placement.side ) );
	const across = [ - 0.5, - 0.25, 0, 0.25, 0.5 ];
	const grid: Vec3[][] = [];

	for ( const t of samples ) {

		const curve = getCurve( t );
		const row: Vec3[] = [];

		for ( const sideAmount of across ) {

			const along = curve.distance - rootCurve.distance;
			const lift = curve.height - rootCurve.height + cup * leafWidth * sideAmount * sideAmount;
			const point: Vec3 = [
				petioleTip[ 0 ] + placement.direction[ 0 ] * along + placement.side[ 0 ] * leafWidth * sideAmount + leafNormal[ 0 ] * lift,
				petioleTip[ 1 ] + placement.direction[ 1 ] * along + placement.side[ 1 ] * leafWidth * sideAmount + leafNormal[ 1 ] * lift,
				petioleTip[ 2 ] + placement.direction[ 2 ] * along + placement.side[ 2 ] * leafWidth * sideAmount + leafNormal[ 2 ] * lift,
			];
			row.push( point );
			const x = ( point[ 0 ] - fruitCenter[ 0 ] ) / fruitRadiusX;
			const y = ( point[ 1 ] - fruitCenter[ 1 ] ) / fruitRadiusY;
			const z = ( point[ 2 ] - fruitCenter[ 2 ] ) / fruitRadiusZ;
			const fruitDistance = x * x + y * y + z * z;
			const overlapsLowerRim = allowFruitRimOverlap && point[ 1 ] <= fruitBottom + fruitRimHeight && fruitDistance >= 0.7;

			if ( point[ 1 ] < foliageScale * 0.005 ) return failPumpkinLeafPlacement( '地面' );
			if ( fruitDistance <= 1 && ! overlapsLowerRim ) return failPumpkinLeafPlacement( '実' );

			for ( let segment = 0; segment < vinePoints.length - 1; segment ++ ) {

				const startRadius = foliageScale * ( 0.015 - segment / ( vinePoints.length - 1 ) * 0.005 );
				const endRadius = foliageScale * ( 0.015 - ( segment + 1 ) / ( vinePoints.length - 1 ) * 0.005 );
				const tubeRadius = Math.max( startRadius, endRadius );
				if ( distanceToSegment( point, vinePoints[ segment ]!, vinePoints[ segment + 1 ]! ) < tubeRadius + vineClearance ) return failPumpkinLeafPlacement( 'つる' );

			}

		}

		grid.push( row );

	}

	// サンプル点の間をつるが通り抜けて、葉の面を貫いていないか。
	for ( let row = 0; row + 1 < grid.length; row ++ ) {
		for ( let column = 0; column + 1 < across.length; column ++ ) {

			const a = grid[ row ]![ column ]!;
			const b = grid[ row ]![ column + 1 ]!;
			const c = grid[ row + 1 ]![ column ]!;
			const d = grid[ row + 1 ]![ column + 1 ]!;

			for ( let segment = 0; segment < vinePoints.length - 1; segment ++ ) {

				const start = vinePoints[ segment ]!;
				const end = vinePoints[ segment + 1 ]!;
				if ( segmentHitsTriangle( start, end, a, b, c ) || segmentHitsTriangle( start, end, b, d, c ) ) return failPumpkinLeafPlacement( 'つる' );

			}

		}
	}

	return placement;

}

function failPumpkinLeafPlacement( reason: string ): never {

	throw new RangeError( `かぼちゃの葉が${ reason }に交差します` );

}

function cubicPoint( start: Vec3, firstControl: Vec3, secondControl: Vec3, end: Vec3, t: number ): Vec3 {

	const inverse = 1 - t;
	const startWeight = inverse * inverse * inverse;
	const firstWeight = 3 * inverse * inverse * t;
	const secondWeight = 3 * inverse * t * t;
	const endWeight = t * t * t;

	return [
		start[ 0 ] * startWeight + firstControl[ 0 ] * firstWeight + secondControl[ 0 ] * secondWeight + end[ 0 ] * endWeight,
		start[ 1 ] * startWeight + firstControl[ 1 ] * firstWeight + secondControl[ 1 ] * secondWeight + end[ 1 ] * endWeight,
		start[ 2 ] * startWeight + firstControl[ 2 ] * firstWeight + secondControl[ 2 ] * secondWeight + end[ 2 ] * endWeight,
	];

}

function appendCubicPoints( points: Vec3[], start: Vec3, firstControl: Vec3, secondControl: Vec3, end: Vec3, steps: number ): void {

	for ( let step = 1; step <= steps; step ++ ) {

		points.push( cubicPoint( start, firstControl, secondControl, end, step / steps ) );

	}

}

function appendCurvedPetiole( builder: MeshBuilder, start: Vec3, end: Vec3, angle: number, foliageScale: number, color: [ number, number, number ] ): void {

	const length = Math.hypot( end[ 0 ] - start[ 0 ], end[ 1 ] - start[ 1 ], end[ 2 ] - start[ 2 ] );
	const side: Vec3 = [ - Math.sin( angle ), 0, Math.cos( angle ) ];
	const middle: Vec3 = [
		( start[ 0 ] + end[ 0 ] ) * 0.5 + side[ 0 ] * length * 0.05,
		( start[ 1 ] + end[ 1 ] ) * 0.5 + foliageScale * 0.002,
		( start[ 2 ] + end[ 2 ] ) * 0.5 + side[ 2 ] * length * 0.05,
	];

	addTube( builder, [ start, middle, end ], [ foliageScale * 0.008, foliageScale * 0.007, foliageScale * 0.006 ], 3, { color, wind: ( t ) => t, capEnd: true } );

}

function createVinePoints( fruitHeight: number, foliageScale: number, center: Vec3, stalkTop: Vec3, random: Random, count: number ): PumpkinVine {

	const coilSteps = 10;
	const startAngle = random.range( 0, Math.PI * 2 );
	const outAngle = startAngle + Math.PI * 0.5;
	const fruitLeafTurn = random.int( 0, 1 ) === 0 ? - 1 : 1;
	const outDirection: Vec3 = [ Math.cos( outAngle ), 0, Math.sin( outAngle ) ];
	const points: Vec3[] = [];

	for ( let step = 0; step <= coilSteps; step ++ ) {

		const t = step / coilSteps;
		const angle = startAngle + t * Math.PI * 2;
		const radius = fruitHeight * ( 0.018 + t * 0.054 );
		const y = stalkTop[ 1 ] + fruitHeight * ( 0.04 * Math.sin( t * Math.PI ) - t * 0.018 );
		points.push( [ stalkTop[ 0 ] + Math.cos( angle ) * radius, y, stalkTop[ 2 ] + Math.sin( angle ) * radius ] );

	}

	const leafArcRadius = Math.max( fruitHeight * 0.46, foliageScale * 0.46 );
	const sideBase: Vec3 = [ center[ 0 ] + outDirection[ 0 ] * leafArcRadius, foliageScale * 0.02, center[ 2 ] + outDirection[ 2 ] * leafArcRadius ];
	const descentAngle = outAngle;
	const descentTangent: Vec3 = [ - Math.sin( descentAngle ) * fruitLeafTurn, 0, Math.cos( descentAngle ) * fruitLeafTurn ];
	// 実の肩から側面を、輪郭の少し外側に沿って降りる（肩を高くした実の中につるが潜らないように）。
	const vineOffset = Math.max( fruitHeight * 0.022, foliageScale * 0.022 );
	const descentProfile = [ 5, 4, 3, 2, 1 ].map( ( index ) => PUMPKIN_FRUIT_PROFILE[ index ]! );

	for ( let step = 0; step < descentProfile.length; step ++ ) {

		const [ profileY, profileRadius ] = descentProfile[ step ]!;
		const along = ( step + 1 ) / ( descentProfile.length + 1 );
		const distance = profileRadius * fruitHeight * PUMPKIN_FRUIT_RADIUS_XZ + vineOffset;
		// 降りながら少し横へふくらませる（端では 0 にして前後の区間となめらかにつなぐ）。
		const drift = descentTangent.map( ( value ) => value * fruitHeight * 0.05 * Math.sin( Math.PI * along ) ) as Vec3;
		points.push( [
			center[ 0 ] + outDirection[ 0 ] * distance + drift[ 0 ],
			center[ 1 ] + ( profileY * 2 - 1 ) * fruitHeight * PUMPKIN_FRUIT_RADIUS_Y + vineOffset * 0.5,
			center[ 2 ] + outDirection[ 2 ] * distance + drift[ 2 ],
		] );

	}

	points.push( sideBase );

	// 実の脇の葉は、つるが実から地面へ降りてくる所（sideBase）を避け、地面を這う区間から出す。
	const fruitLeafBases: Vec3[] = [];
	const fruitArcSteps = 8;

	for ( let step = 1; step <= fruitArcSteps; step ++ ) {

		const angle = outAngle + fruitLeafTurn * step * Math.PI / 3 / 4;
		const base: Vec3 = [ center[ 0 ] + Math.cos( angle ) * leafArcRadius, foliageScale * 0.02, center[ 2 ] + Math.sin( angle ) * leafArcRadius ];
		points.push( base );
		if ( step === 2 || step === 5 || step === fruitArcSteps ) fruitLeafBases.push( base );

	}

	const arcEnd = points[ points.length - 1 ]!;
	const arcAngle = Math.atan2( arcEnd[ 2 ] - center[ 2 ], arcEnd[ 0 ] - center[ 0 ] );
	const arcTangent: Vec3 = [ - Math.sin( arcAngle ) * fruitLeafTurn, 0, Math.cos( arcAngle ) * fruitLeafTurn ];
	const groundLength = fruitHeight * 0.62;
	const groundHeight = foliageScale * 0.035;
	const groundEnd: Vec3 = [ arcEnd[ 0 ] + arcTangent[ 0 ] * groundLength, groundHeight, arcEnd[ 2 ] + arcTangent[ 2 ] * groundLength ];
	const groundSide: Vec3 = [ Math.cos( arcAngle ), 0, Math.sin( arcAngle ) ];
	const groundMid: Vec3 = [
		( arcEnd[ 0 ] + groundEnd[ 0 ] ) * 0.5 + groundSide[ 0 ] * groundLength * 0.12,
		groundHeight,
		( arcEnd[ 2 ] + groundEnd[ 2 ] ) * 0.5 + groundSide[ 2 ] * groundLength * 0.12,
	];
	const groundFirstControl: Vec3 = [ arcEnd[ 0 ] + arcTangent[ 0 ] * groundLength * 0.22, groundHeight, arcEnd[ 2 ] + arcTangent[ 2 ] * groundLength * 0.22 ];
	const groundSecondControl: Vec3 = [ groundMid[ 0 ] - arcTangent[ 0 ] * groundLength * 0.22, groundMid[ 1 ], groundMid[ 2 ] - arcTangent[ 2 ] * groundLength * 0.22 ];
	appendCubicPoints( points, arcEnd, groundFirstControl, groundSecondControl, groundMid, 3 );
	const groundThirdControl: Vec3 = [ groundMid[ 0 ] + arcTangent[ 0 ] * groundLength * 0.22, groundMid[ 1 ], groundMid[ 2 ] + arcTangent[ 2 ] * groundLength * 0.22 ];
	const groundFourthControl: Vec3 = [ groundEnd[ 0 ] - arcTangent[ 0 ] * groundLength * 0.22, groundEnd[ 1 ], groundEnd[ 2 ] - arcTangent[ 2 ] * groundLength * 0.22 ];
	appendCubicPoints( points, groundMid, groundThirdControl, groundFourthControl, groundEnd, 4 );

	if ( points.length !== count ) throw new RangeError( 'かぼちゃのつるの分割数が一致しません' );

	const rootStart = points[ points.length - 2 ]!;
	const rootEnd = points[ points.length - 1 ]!;
	const rootLength = Math.hypot( rootEnd[ 0 ] - rootStart[ 0 ], rootEnd[ 2 ] - rootStart[ 2 ] );
	const rootDirection: Vec3 = [ ( rootEnd[ 0 ] - rootStart[ 0 ] ) / rootLength, 0, ( rootEnd[ 2 ] - rootStart[ 2 ] ) / rootLength ];

	return { points, fruitLeafBases, fruitLeafTurn, rootDirection };

}

function addPumpkinFruit( builder: MeshBuilder, center: Vec3, fruitHeight: number, grooves: number, phase: number, segments: number, color: [ number, number, number ] ): void {

	const radiusX = fruitHeight * PUMPKIN_FRUIT_RADIUS_XZ;
	const radiusY = fruitHeight * PUMPKIN_FRUIT_RADIUS_Y;
	const radiusZ = fruitHeight * PUMPKIN_FRUIT_RADIUS_XZ;
	const profiles = PUMPKIN_FRUIT_PROFILE;
	const grooveDepth = 0.12;
	const rings: number[][] = [];

	for ( let profileIndex = 0; profileIndex < profiles.length; profileIndex ++ ) {

		const [ profileY, profileRadius ] = profiles[ profileIndex ]!;
		const previousProfile = profiles[ Math.max( 0, profileIndex - 1 ) ]!;
		const nextProfile = profiles[ Math.min( profiles.length - 1, profileIndex + 1 ) ]!;
		// 輪郭の接線（高さが戻るくぼみでも向きが正しくなるよう、高さと半径の差をそのまま使う）。
		const profileRadiusStep = nextProfile[ 1 ] - previousProfile[ 1 ];
		const profileHeightStep = nextProfile[ 0 ] - previousProfile[ 0 ];

		const normalizedY = profileY * 2 - 1;
		const ring: number[] = [];
	const y = center[ 1 ] - radiusY + profileY * radiusY * 2;

		for ( let segment = 0; segment < segments; segment ++ ) {

			const theta = segment / segments * Math.PI * 2 - phase / grooves;
			const ribAngle = grooves * theta + phase;
			// 房ごとに丸い弧（半円）でふくらませ、房の継ぎ目だけを細い谷にする。cos の波だと山と谷が同じ形で星形に見えた。
			const lobeAngle = Math.atan2( Math.sin( ribAngle ), Math.cos( ribAngle ) );
			const lobeOffset = lobeAngle / Math.PI;
			const lobeArc = Math.sqrt( Math.max( 0, 1 - lobeOffset * lobeOffset ) );
			const rib = lobeArc * 2 - 1;
			const ribDerivative = - lobeOffset / Math.max( lobeArc, 0.2 ) / Math.PI * grooves * 2;
			const grooveRadius = 1 - grooveDepth + grooveDepth * lobeArc;
			const radial = profileRadius * grooveRadius;
			const radialProfileStep = profileRadiusStep * grooveRadius;
			const radialThetaDerivative = profileRadius * grooveDepth * ribDerivative * 0.5;
			const xRadius = profileRadius * radiusX * grooveRadius;
			const zRadius = profileRadius * radiusZ * grooveRadius;
			const position: Vec3 = [ center[ 0 ] + Math.cos( theta ) * xRadius, y, center[ 2 ] + Math.sin( theta ) * zRadius ];
			const profileTangent: Vec3 = [ Math.cos( theta ) * radiusX * radialProfileStep, radiusY * 2 * profileHeightStep, Math.sin( theta ) * radiusZ * radialProfileStep ];
			const angleTangent: Vec3 = [
				- Math.sin( theta ) * radiusX * radial + Math.cos( theta ) * radiusX * radialThetaDerivative,
				0,
				Math.cos( theta ) * radiusZ * radial + Math.sin( theta ) * radiusZ * radialThetaDerivative,
			];
			const normal: Vec3 = [
				profileTangent[ 1 ] * angleTangent[ 2 ] - profileTangent[ 2 ] * angleTangent[ 1 ],
				profileTangent[ 2 ] * angleTangent[ 0 ] - profileTangent[ 0 ] * angleTangent[ 2 ],
				profileTangent[ 0 ] * angleTangent[ 1 ] - profileTangent[ 1 ] * angleTangent[ 0 ],
			];
			const normalLength = Math.hypot( normal[ 0 ], normal[ 1 ], normal[ 2 ] );
			const shade = Math.min( 1, 0.7 + 0.12 * ( normalizedY + 1 ) * 0.5 + 0.13 * rib );
			ring.push( builder.addVertex( position, [ normal[ 0 ] / normalLength, normal[ 1 ] / normalLength, normal[ 2 ] / normalLength ], [ segment / segments, profileY ], scaleColor( color, shade ), 0 ) );

		}

		rings.push( ring );

	}

	const bottom: Vec3 = [ center[ 0 ], center[ 1 ] - radiusY, center[ 2 ] ];
	// 上面の中心はヘタの付け根で、肩より低くくぼませる。
	const top: Vec3 = [ center[ 0 ], center[ 1 ] + radiusY * PUMPKIN_TOP_DIMPLE, center[ 2 ] ];
	const bottomIndex = builder.addVertex( bottom, [ 0, - 1, 0 ], [ 0.5, 0 ], scaleColor( color, 0.68 ), 0 );
	const topIndex = builder.addVertex( top, [ 0, 1, 0 ], [ 0.5, 1 ], scaleColor( color, 1.02 ), 0 );

	for ( let segment = 0; segment < segments; segment ++ ) {
		builder.addTriangle( bottomIndex, rings[ 0 ]![ segment ]!, rings[ 0 ]![ ( segment + 1 ) % segments ]! );
	}

	for ( let row = 0; row < rings.length - 1; row ++ ) {
		for ( let segment = 0; segment < segments; segment ++ ) {

			const next = ( segment + 1 ) % segments;
			const a = rings[ row ]![ segment ]!;
			const b = rings[ row + 1 ]![ segment ]!;
			const c = rings[ row ]![ next ]!;
			const d = rings[ row + 1 ]![ next ]!;
			builder.addTriangle( a, b, c );
			builder.addTriangle( b, d, c );

		}
	}

	for ( let segment = 0; segment < segments; segment ++ ) {
		builder.addTriangle( topIndex, rings[ rings.length - 1 ]![ ( segment + 1 ) % segments ]!, rings[ rings.length - 1 ]![ segment ]! );
	}

}

function buildPumpkinMesh(
	seed: number,
	fruitHeight: number,
	fruitColor: [ number, number, number ],
	stalkColor: [ number, number, number ],
	vineColor: [ number, number, number ],
	detail: PumpkinDetail,
	foliageScale: number,
): MeshData {

	const random = createRandom( seed );
	const builder = new MeshBuilder();
	const fruitPartIndex = 0;
	const stalkPartIndex = 1;
	const vinePartIndex = 2;
	const leafPartIndex = 3;
	// 房は 5 つ（参考の写真・モデル）。1 房 6 分割で、頂点を輪郭の段に回す。
	const grooveCount = 5 + random.int( 0, 0 );
	const groovePhase = random.range( 0, Math.PI * 2 );
	// 実は数 cm 土に埋めて接地させる。
	const fruitCenter: Vec3 = [ random.range( - 0.012, 0.012 ) * fruitHeight, fruitHeight * 0.187, random.range( - 0.012, 0.012 ) * fruitHeight ];
	// 1 房 6 分割にする。房の谷（ribAngle = π）にちょうど頂点が来るよう偶数にする。5 分割だと谷を飛ばして房が消えた。
	const fruitSegments = grooveCount * 6;

	builder.beginGroup( fruitPartIndex );
	addPumpkinFruit( builder, fruitCenter, fruitHeight, grooveCount, groovePhase, fruitSegments, fruitColor );

	builder.beginGroup( stalkPartIndex );
	const fruitTop = fruitCenter[ 1 ] + fruitHeight * PUMPKIN_FRUIT_RADIUS_Y * PUMPKIN_TOP_DIMPLE;
	const stalkSpine: Vec3[] = [
		[ fruitCenter[ 0 ], fruitTop - fruitHeight * 0.018, fruitCenter[ 2 ] ],
		[ fruitCenter[ 0 ] + fruitHeight * 0.012, fruitTop + fruitHeight * 0.033, fruitCenter[ 2 ] - fruitHeight * 0.005 ],
		[ fruitCenter[ 0 ] + fruitHeight * 0.02, fruitTop + fruitHeight * 0.08, fruitCenter[ 2 ] + fruitHeight * 0.008 ],
	];
	addTube( builder, stalkSpine, [ fruitHeight * 0.052, fruitHeight * 0.044, fruitHeight * 0.034 ], 6, { color: scaleColor( stalkColor, 1 ), wind: ( t ) => t * 0.18, capEnd: true } );

	const stalkTop = stalkSpine[ stalkSpine.length - 1 ]!;
	const vine = createVinePoints( fruitHeight, foliageScale, fruitCenter, stalkTop, random, detail.vinePoints );

	builder.beginGroup( vinePartIndex );
	addTube( builder, vine.points, vine.points.map( ( _point, index ) => foliageScale * ( 0.015 - index / ( vine.points.length - 1 ) * 0.005 ) ), detail.vineSides, { color: scaleColor( vineColor, 1 ), wind: ( t ) => 0.12 + t * 0.3, capEnd: true } );

	const leafPlacements: PumpkinLeafPlacement[] = [];
	const fruitLeafCount = 3;
	const rootLeafCount = detail.leafCount - fruitLeafCount;

	for ( let leaf = 0; leaf < fruitLeafCount; leaf ++ ) {

		const base = vine.fruitLeafBases[ leaf ]!;
		const radialAngle = Math.atan2( base[ 2 ] - fruitCenter[ 2 ], base[ 0 ] - fruitCenter[ 0 ] );
		const tangentAngle = radialAngle + vine.fruitLeafTurn * Math.PI * 0.5;
		const leafLength = foliageScale * random.range( 0.2, 0.22 );
		const leafWidth = foliageScale * random.range( 0.22, 0.24 );
		const curl = - random.range( 0.08, 0.12 );
		const cup = random.range( 0.1, 0.14 );
		const pitch = random.range( - 0.04, 0.26 );
		const roll = random.range( - 0.24, 0.24 );
		const placement = placePumpkinLeaf( ( angleOffset, tiltScale ) => createPumpkinLeafPlacement(
			base,
			tangentAngle + angleOffset,
			radialAngle + Math.PI,
			foliageScale * 0.06,
			foliageScale * 0.045,
			leafLength,
			leafWidth,
			curl,
			cup,
			fruitCenter,
			fruitHeight,
			foliageScale,
			vine.points,
			leafPlacements,
			true,
			pitch * tiltScale,
			roll * tiltScale,
		) );
		builder.beginGroup( vinePartIndex );
		appendCurvedPetiole( builder, base, placement.petioleTip, radialAngle + Math.PI, foliageScale, scaleColor( vineColor, 0.92 ) );
		leafPlacements.push( placement );

	}

	const root = vine.points[ vine.points.length - 1 ]!;
	const rootAngle = Math.atan2( vine.rootDirection[ 2 ], vine.rootDirection[ 0 ] );

	for ( let leaf = 0; leaf < rootLeafCount; leaf ++ ) {

		const angle = rootAngle + ( leaf - ( rootLeafCount - 1 ) * 0.5 ) * 2;
		const leafLength = foliageScale * random.range( 0.17, 0.19 );
		const leafWidth = foliageScale * random.range( 0.17, 0.19 );
		const curl = - random.range( 0.14, 0.21 );
		const cup = random.range( 0.24, 0.3 );
		const pitch = random.range( - 0.04, 0.26 );
		const roll = random.range( - 0.24, 0.24 );
		const placement = placePumpkinLeaf( ( angleOffset, tiltScale ) => createPumpkinLeafPlacement(
			root,
			angle + angleOffset,
			angle + angleOffset,
			foliageScale * 0.11,
			foliageScale * 0.015,
			leafLength,
			leafWidth,
			curl,
			cup,
			fruitCenter,
			fruitHeight,
			foliageScale,
			vine.points,
			leafPlacements,
			false,
			pitch * tiltScale,
			roll * tiltScale,
		) );
		builder.beginGroup( vinePartIndex );
		appendCurvedPetiole( builder, root, placement.petioleTip, Math.atan2( placement.petioleTip[ 2 ] - root[ 2 ], placement.petioleTip[ 0 ] - root[ 0 ] ), foliageScale, scaleColor( vineColor, 0.92 ) );
		leafPlacements.push( placement );

	}

	builder.beginGroup( leafPartIndex );

	for ( let leaf = 0; leaf < leafPlacements.length; leaf ++ ) {

		const placement = leafPlacements[ leaf ]!;
		const rootAngle = placement.curl * PUMPKIN_LEAF_ROOT_PROGRESS;
		const rootDistance = Math.abs( placement.curl ) <= 1e-8 ? placement.length * PUMPKIN_LEAF_ROOT_PROGRESS : placement.length * Math.sin( rootAngle ) / placement.curl;
		const rootHeight = Math.abs( placement.curl ) <= 1e-8 ? 0 : - placement.length * ( 1 - Math.cos( rootAngle ) ) / placement.curl;
		const leafNormal = normalizeVector( crossVector( placement.direction, placement.side ) );
		const leafBase: Vec3 = [
			placement.petioleTip[ 0 ] - placement.direction[ 0 ] * rootDistance - leafNormal[ 0 ] * rootHeight,
			placement.petioleTip[ 1 ] - placement.direction[ 1 ] * rootDistance - leafNormal[ 1 ] * rootHeight,
			placement.petioleTip[ 2 ] - placement.direction[ 2 ] * rootDistance - leafNormal[ 2 ] * rootHeight,
		];
		addBentLeaf( builder, {
			base: leafBase,
			direction: placement.direction,
			side: placement.side,
			length: placement.length,
			width: placement.width,
			curl: placement.curl,
			cup: placement.cup,
			columns: detail.leafColumns,
			rows: detail.leafRows,
			uvRect: [ 0, 0, 1, 1 ],
			color: [ 0.88, 0.91, 0.78 ],
			normalBend: 0.34,
		}, leafPartIndex );

	}

	return builder.build();

}

function getPumpkinMeshTop( mesh: MeshData ): number {

	let top = - Infinity;

	for ( let index = 1; index < mesh.positions.length; index += 3 ) top = Math.max( top, mesh.positions[ index ]! );

	return top;

}

function fitPumpkinMeshToDefaultHeight( mesh: MeshData, seed: number, detail: PumpkinDetail ): void {

	const reference = buildPumpkinMesh( seed, DEFAULT_PUMPKIN_HEIGHT, [ 1, 1, 1 ], [ 1, 1, 1 ], [ 1, 1, 1 ], detail, DEFAULT_PUMPKIN_HEIGHT );
	const fit = DEFAULT_PUMPKIN_HEIGHT / getPumpkinMeshTop( reference );

	for ( let index = 0; index < mesh.positions.length; index ++ ) mesh.positions[ index ]! *= fit;

}

export function generatePumpkinData( options: PumpkinOptions = {} ): VegetationData {

	const seed = options.seed ?? 1;
	const height = options.height ?? DEFAULT_PUMPKIN_HEIGHT;
	const fruitColor = options.fruitColor ?? DEFAULT_PUMPKIN_FRUIT_COLOR;
	const stalkColor = options.stalkColor ?? DEFAULT_PUMPKIN_STALK_COLOR;
	const vineColor = options.vineColor ?? DEFAULT_PUMPKIN_VINE_COLOR;
	const leafColor = options.leafColor ?? DEFAULT_PUMPKIN_LEAF_COLOR;

	if ( ! Number.isFinite( height ) || height <= 0 ) {
		throw new RangeError( 'Pumpkin height must be a positive finite number' );
	}

	const detail = lodDetails[ 0 ]!;
	const fruitScale = height / DEFAULT_PUMPKIN_HEIGHT;
	const foliageScale = DEFAULT_PUMPKIN_HEIGHT;
	const fruitHeight = DEFAULT_PUMPKIN_HEIGHT * fruitScale;
	const lod0 = buildPumpkinMesh( seed, fruitHeight, [ 1, 1, 1 ], [ 1, 1, 1 ], [ 1, 1, 1 ], detail, foliageScale );
	if ( height === DEFAULT_PUMPKIN_HEIGHT ) fitCropMeshes( [ lod0 ], height );
	else fitPumpkinMeshToDefaultHeight( lod0, seed, detail );
	const leaf = createPumpkinLeafTextures( seed );
	const parts: PartDef[] = [
		{
			name: 'fruit',
			defaultColor: fruitColor,
			texture: null,
			roughness: 0.74,
			alphaTest: 0,
			doubleSided: false,
			flatShading: false,
		},
		{
			name: 'stalk',
			defaultColor: stalkColor,
			texture: null,
			roughness: 0.84,
			alphaTest: 0,
			doubleSided: false,
			flatShading: false,
		},
		{
			name: 'vine',
			defaultColor: vineColor,
			texture: null,
			roughness: 0.86,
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
		kind: 'pumpkin',
		parts,
		lods: [ lod0, lod0, lod0, lod0, lod0 ],
		collider: null,
		textures: { leaf: leaf.color },
		bounds: { radius: getCropBoundsRadius( lod0 ), height: getPumpkinMeshTop( lod0 ) },
	};

}

export function normalizePumpkinGenerationOptions(
	options: PumpkinOptions,
	colors: Record<string, number> = {},
): NormalizedVegetationGeneration<PumpkinOptions> {

	const fruitColor = colors.fruit ?? options.fruitColor ?? DEFAULT_PUMPKIN_FRUIT_COLOR;
	const stalkColor = colors.stalk ?? options.stalkColor ?? DEFAULT_PUMPKIN_STALK_COLOR;
	const vineColor = colors.vine ?? options.vineColor ?? DEFAULT_PUMPKIN_VINE_COLOR;
	const leafColor = colors.leaf ?? options.leafColor ?? DEFAULT_PUMPKIN_LEAF_COLOR;
	return {
		options: { seed: options.seed, height: options.height ?? DEFAULT_PUMPKIN_HEIGHT, fruitColor, stalkColor, vineColor, leafColor },
		colors: { fruit: fruitColor, stalk: stalkColor, vine: vineColor, leaf: leafColor },
	};

}
