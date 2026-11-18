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

function isPumpkinLeafCircleClear( placement: PumpkinLeafPlacement, existing: PumpkinLeafPlacement[], height: number ): boolean {

	const circle = getPumpkinLeafCircle( placement );

	for ( const other of existing ) {

		const otherCircle = getPumpkinLeafCircle( other );
		const overlap = circle.radius + otherCircle.radius - Math.hypot( circle.x - otherCircle.x, circle.z - otherCircle.z );
		if ( overlap > height * 0.02 ) return false;

	}

	return true;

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
	height: number,
	vinePoints: Vec3[],
	existingLeaves: PumpkinLeafPlacement[],
	allowFruitRimOverlap: boolean,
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
		direction: [ leafX, 0, leafZ ],
		side: [ leafZ, 0, - leafX ],
		length: leafLength,
		width: leafWidth,
		curl,
		cup,
	};
	const fruitRadiusX = height * 0.365;
	const fruitRadiusY = height * 0.245;
	const fruitRadiusZ = height * 0.365;
	const fruitBottom = fruitCenter[ 1 ] - fruitRadiusY;
	// 実の下の縁に葉が少しかぶってよい高さ（地面からの高さで決める。実を平たくしても葉の置き場が変わらないように）。
	const fruitRimHeight = height * 0.16;
	const vineClearance = height * 0.018;
	const samples = [ 0, 0.1, 0.18, 0.28, PUMPKIN_LEAF_ROOT_PROGRESS, 0.5, 0.7, 0.88, 1 ];
	const getCurve = ( t: number ): { distance: number; height: number } => {
		const angle = curl * t;
		return {
			distance: Math.abs( curl ) <= 1e-8 ? leafLength * t : leafLength * Math.sin( angle ) / curl,
			height: Math.abs( curl ) <= 1e-8 ? 0 : - leafLength * ( 1 - Math.cos( angle ) ) / curl,
		};
	};
	const rootCurve = getCurve( PUMPKIN_LEAF_ROOT_PROGRESS );

	if ( ! isPumpkinLeafCircleClear( placement, existingLeaves, height ) ) {
		throw new RangeError( 'かぼちゃの葉同士が重なります' );
	}

	for ( const t of samples ) {

		const curve = getCurve( t );
		const across = [ - 0.5, 0, 0.5 ];

		for ( const sideAmount of across ) {

			const point: Vec3 = [
				petioleTip[ 0 ] + placement.direction[ 0 ] * ( curve.distance - rootCurve.distance ) + placement.side[ 0 ] * leafWidth * sideAmount,
				petioleTip[ 1 ] + curve.height - rootCurve.height + cup * leafWidth * sideAmount * sideAmount,
				petioleTip[ 2 ] + placement.direction[ 2 ] * ( curve.distance - rootCurve.distance ) + placement.side[ 2 ] * leafWidth * sideAmount,
			];
			const x = ( point[ 0 ] - fruitCenter[ 0 ] ) / fruitRadiusX;
			const y = ( point[ 1 ] - fruitCenter[ 1 ] ) / fruitRadiusY;
			const z = ( point[ 2 ] - fruitCenter[ 2 ] ) / fruitRadiusZ;
			const fruitDistance = x * x + y * y + z * z;
			const overlapsLowerRim = allowFruitRimOverlap && point[ 1 ] <= fruitBottom + fruitRimHeight && fruitDistance >= 0.7;

			if ( point[ 1 ] < height * 0.005 ) return failPumpkinLeafPlacement( '地面' );
			if ( fruitDistance <= 1 && ! overlapsLowerRim ) return failPumpkinLeafPlacement( '実' );

			for ( let segment = 0; segment < vinePoints.length - 1; segment ++ ) {

				const startRadius = height * ( 0.015 - segment / ( vinePoints.length - 1 ) * 0.005 );
				const endRadius = height * ( 0.015 - ( segment + 1 ) / ( vinePoints.length - 1 ) * 0.005 );
				const tubeRadius = Math.max( startRadius, endRadius );
				if ( distanceToSegment( point, vinePoints[ segment ]!, vinePoints[ segment + 1 ]! ) < tubeRadius + vineClearance ) return failPumpkinLeafPlacement( 'つる' );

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

function appendCurvedPetiole( builder: MeshBuilder, start: Vec3, end: Vec3, angle: number, height: number, color: [ number, number, number ] ): void {

	const length = Math.hypot( end[ 0 ] - start[ 0 ], end[ 1 ] - start[ 1 ], end[ 2 ] - start[ 2 ] );
	const side: Vec3 = [ - Math.sin( angle ), 0, Math.cos( angle ) ];
	const middle: Vec3 = [
		( start[ 0 ] + end[ 0 ] ) * 0.5 + side[ 0 ] * length * 0.05,
		( start[ 1 ] + end[ 1 ] ) * 0.5 + height * 0.002,
		( start[ 2 ] + end[ 2 ] ) * 0.5 + side[ 2 ] * length * 0.05,
	];

	addTube( builder, [ start, middle, end ], [ height * 0.008, height * 0.007, height * 0.006 ], 3, { color, wind: ( t ) => t, capEnd: true } );

}

function createVinePoints( height: number, center: Vec3, stalkTop: Vec3, random: Random, count: number ): PumpkinVine {

	const coilSteps = 10;
	const startAngle = random.range( 0, Math.PI * 2 );
	const outAngle = startAngle + Math.PI * 0.5;
	const fruitLeafTurn = random.int( 0, 1 ) === 0 ? - 1 : 1;
	const outDirection: Vec3 = [ Math.cos( outAngle ), 0, Math.sin( outAngle ) ];
	const points: Vec3[] = [];

	for ( let step = 0; step <= coilSteps; step ++ ) {

		const t = step / coilSteps;
		const angle = startAngle + t * Math.PI * 2;
		const radius = height * ( 0.018 + t * 0.054 );
		const y = stalkTop[ 1 ] + height * ( 0.04 * Math.sin( t * Math.PI ) - t * 0.018 );
		points.push( [ stalkTop[ 0 ] + Math.cos( angle ) * radius, y, stalkTop[ 2 ] + Math.sin( angle ) * radius ] );

	}

	const coilEnd = points[ points.length - 1 ]!;
	const sideBase: Vec3 = [ center[ 0 ] + outDirection[ 0 ] * height * 0.46, height * 0.02, center[ 2 ] + outDirection[ 2 ] * height * 0.46 ];
	// ヘタから実の肩に沿って降りる（宙に張らない）。
	const descentFirstControl: Vec3 = [ coilEnd[ 0 ] + outDirection[ 0 ] * height * 0.27, coilEnd[ 1 ] - height * 0.045, coilEnd[ 2 ] + outDirection[ 2 ] * height * 0.27 ];
	const descentAngle = outAngle;
	const descentTangent: Vec3 = [ - Math.sin( descentAngle ) * fruitLeafTurn, 0, Math.cos( descentAngle ) * fruitLeafTurn ];
	const descentSecondControl: Vec3 = [ sideBase[ 0 ] - descentTangent[ 0 ] * height * 0.12, sideBase[ 1 ], sideBase[ 2 ] - descentTangent[ 2 ] * height * 0.12 ];
	appendCubicPoints( points, coilEnd, descentFirstControl, descentSecondControl, sideBase, PUMPKIN_CURVE_STEPS );

	const fruitLeafBases: Vec3[] = [ sideBase ];
	const fruitArcSteps = 8;

	for ( let step = 1; step <= fruitArcSteps; step ++ ) {

		const angle = outAngle + fruitLeafTurn * step * Math.PI / 3 / 4;
		const base: Vec3 = [ center[ 0 ] + Math.cos( angle ) * height * 0.46, height * 0.02, center[ 2 ] + Math.sin( angle ) * height * 0.46 ];
		points.push( base );
		if ( step === fruitArcSteps / 2 || step === fruitArcSteps ) fruitLeafBases.push( base );

	}

	const arcEnd = points[ points.length - 1 ]!;
	const arcAngle = Math.atan2( arcEnd[ 2 ] - center[ 2 ], arcEnd[ 0 ] - center[ 0 ] );
	const arcTangent: Vec3 = [ - Math.sin( arcAngle ) * fruitLeafTurn, 0, Math.cos( arcAngle ) * fruitLeafTurn ];
	const groundLength = height * 0.62;
	const groundEnd: Vec3 = [ arcEnd[ 0 ] + arcTangent[ 0 ] * groundLength, height * 0.035, arcEnd[ 2 ] + arcTangent[ 2 ] * groundLength ];
	const groundSide: Vec3 = [ Math.cos( arcAngle ), 0, Math.sin( arcAngle ) ];
	const groundMid: Vec3 = [
		( arcEnd[ 0 ] + groundEnd[ 0 ] ) * 0.5 + groundSide[ 0 ] * groundLength * 0.12,
		height * 0.035,
		( arcEnd[ 2 ] + groundEnd[ 2 ] ) * 0.5 + groundSide[ 2 ] * groundLength * 0.12,
	];
	const groundFirstControl: Vec3 = [ arcEnd[ 0 ] + arcTangent[ 0 ] * groundLength * 0.22, height * 0.035, arcEnd[ 2 ] + arcTangent[ 2 ] * groundLength * 0.22 ];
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

function addPumpkinFruit( builder: MeshBuilder, center: Vec3, height: number, grooves: number, phase: number, segments: number, color: [ number, number, number ] ): void {

	const radiusX = height * 0.365;
	const radiusY = height * 0.245;
	const radiusZ = height * 0.365;
	const profiles: [ number, number ][] = [ [ 0.04, 0.26 ], [ 0.15, 0.68 ], [ 0.36, 0.93 ], [ 0.64, 0.93 ], [ 0.85, 0.68 ], [ 0.96, 0.26 ] ];
	const grooveDepth = 0.12;
	const rings: number[][] = [];

	for ( let profileIndex = 0; profileIndex < profiles.length; profileIndex ++ ) {

		const [ profileY, profileRadius ] = profiles[ profileIndex ]!;
		const previousProfile = profiles[ Math.max( 0, profileIndex - 1 ) ]!;
		const nextProfile = profiles[ Math.min( profiles.length - 1, profileIndex + 1 ) ]!;
		const profileRadiusDerivative = ( nextProfile[ 1 ] - previousProfile[ 1 ] ) / ( nextProfile[ 0 ] - previousProfile[ 0 ] );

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
			const radialProfileDerivative = profileRadiusDerivative * grooveRadius;
			const radialThetaDerivative = profileRadius * grooveDepth * ribDerivative * 0.5;
			const xRadius = profileRadius * radiusX * grooveRadius;
			const zRadius = profileRadius * radiusZ * grooveRadius;
			const position: Vec3 = [ center[ 0 ] + Math.cos( theta ) * xRadius, y, center[ 2 ] + Math.sin( theta ) * zRadius ];
			const profileTangent: Vec3 = [ Math.cos( theta ) * radiusX * radialProfileDerivative, radiusY * 2, Math.sin( theta ) * radiusZ * radialProfileDerivative ];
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
	const top: Vec3 = [ center[ 0 ], center[ 1 ] + radiusY, center[ 2 ] ];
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
	height: number,
	fruitColor: [ number, number, number ],
	stalkColor: [ number, number, number ],
	vineColor: [ number, number, number ],
	detail: PumpkinDetail,
): MeshData {

	const random = createRandom( seed );
	const builder = new MeshBuilder();
	const fruitPartIndex = 0;
	const stalkPartIndex = 1;
	const vinePartIndex = 2;
	const leafPartIndex = 3;
	const grooveCount = random.int( 5, 6 );
	const groovePhase = random.range( 0, Math.PI * 2 );
	// 実は数 cm 土に埋めて接地させる。
	const fruitCenter: Vec3 = [ random.range( - 0.012, 0.012 ) * height, height * 0.181, random.range( - 0.012, 0.012 ) * height ];
	// 1 房 6 分割にする。房の谷（ribAngle = π）にちょうど頂点が来るよう偶数にする。5 分割だと谷を飛ばして房が消えた。
	const fruitSegments = grooveCount * 6;

	builder.beginGroup( fruitPartIndex );
	addPumpkinFruit( builder, fruitCenter, height, grooveCount, groovePhase, fruitSegments, fruitColor );

	builder.beginGroup( stalkPartIndex );
	const fruitTop = fruitCenter[ 1 ] + height * 0.245;
	const stalkSpine: Vec3[] = [
		[ fruitCenter[ 0 ], fruitTop - height * 0.018, fruitCenter[ 2 ] ],
		[ fruitCenter[ 0 ] + height * 0.012, fruitTop + height * 0.033, fruitCenter[ 2 ] - height * 0.005 ],
		[ fruitCenter[ 0 ] + height * 0.02, fruitTop + height * 0.08, fruitCenter[ 2 ] + height * 0.008 ],
	];
	addTube( builder, stalkSpine, [ height * 0.052, height * 0.044, height * 0.034 ], 6, { color: scaleColor( stalkColor, 1 ), wind: ( t ) => t * 0.18, capEnd: true } );

	const stalkTop = stalkSpine[ stalkSpine.length - 1 ]!;
	const vine = createVinePoints( height, fruitCenter, stalkTop, random, detail.vinePoints );

	builder.beginGroup( vinePartIndex );
	addTube( builder, vine.points, vine.points.map( ( _point, index ) => height * ( 0.015 - index / ( vine.points.length - 1 ) * 0.005 ) ), detail.vineSides, { color: scaleColor( vineColor, 1 ), wind: ( t ) => 0.12 + t * 0.3, capEnd: true } );

	const leafPlacements: PumpkinLeafPlacement[] = [];
	const fruitLeafCount = 3;
	const rootLeafCount = detail.leafCount - fruitLeafCount;

	for ( let leaf = 0; leaf < fruitLeafCount; leaf ++ ) {

		const base = vine.fruitLeafBases[ leaf ]!;
		const radialAngle = Math.atan2( base[ 2 ] - fruitCenter[ 2 ], base[ 0 ] - fruitCenter[ 0 ] );
		const tangentAngle = radialAngle + vine.fruitLeafTurn * Math.PI * 0.5;
		const placement = createPumpkinLeafPlacement(
			base,
			tangentAngle,
			radialAngle + Math.PI,
			height * 0.06,
			height * 0.045,
			height * random.range( 0.2, 0.22 ),
			height * random.range( 0.22, 0.24 ),
			- random.range( 0.08, 0.12 ),
			random.range( 0.1, 0.14 ),
			fruitCenter,
			height,
			vine.points,
			leafPlacements,
			true,
		);
		builder.beginGroup( vinePartIndex );
		appendCurvedPetiole( builder, base, placement.petioleTip, radialAngle + Math.PI, height, scaleColor( vineColor, 0.92 ) );
		leafPlacements.push( placement );

	}

	const root = vine.points[ vine.points.length - 1 ]!;
	const rootAngle = Math.atan2( vine.rootDirection[ 2 ], vine.rootDirection[ 0 ] );

	for ( let leaf = 0; leaf < rootLeafCount; leaf ++ ) {

		const angle = rootAngle + ( leaf - ( rootLeafCount - 1 ) * 0.5 ) * 2;
		const placement = createPumpkinLeafPlacement(
			root,
			angle,
			angle,
			height * 0.11,
			height * 0.015,
			height * random.range( 0.17, 0.19 ),
			height * random.range( 0.17, 0.19 ),
			- random.range( 0.14, 0.21 ),
			random.range( 0.24, 0.3 ),
			fruitCenter,
			height,
			vine.points,
			leafPlacements,
			false,
		);
		builder.beginGroup( vinePartIndex );
		appendCurvedPetiole( builder, root, placement.petioleTip, angle, height, scaleColor( vineColor, 0.92 ) );
		leafPlacements.push( placement );

	}

	builder.beginGroup( leafPartIndex );

	for ( let leaf = 0; leaf < leafPlacements.length; leaf ++ ) {

		const placement = leafPlacements[ leaf ]!;
		const rootAngle = placement.curl * PUMPKIN_LEAF_ROOT_PROGRESS;
		const rootDistance = Math.abs( placement.curl ) <= 1e-8 ? placement.length * PUMPKIN_LEAF_ROOT_PROGRESS : placement.length * Math.sin( rootAngle ) / placement.curl;
		const rootHeight = Math.abs( placement.curl ) <= 1e-8 ? 0 : - placement.length * ( 1 - Math.cos( rootAngle ) ) / placement.curl;
		const leafBase: Vec3 = [
			placement.petioleTip[ 0 ] - placement.direction[ 0 ] * rootDistance,
			placement.petioleTip[ 1 ] - rootHeight,
			placement.petioleTip[ 2 ] - placement.direction[ 2 ] * rootDistance,
		];
		// 葉ごとに少しだけ前後・左右へ傾ける（全部水平だと板を並べたように見えた）。乱数は配置の後で引く。
		const pitch = random.range( - 0.04, 0.26 );
		const roll = random.range( - 0.24, 0.24 );
		const tiltedDirection: Vec3 = [ placement.direction[ 0 ] * Math.cos( pitch ), placement.direction[ 1 ] + Math.sin( pitch ), placement.direction[ 2 ] * Math.cos( pitch ) ];
		const directionLength = Math.hypot( tiltedDirection[ 0 ], tiltedDirection[ 1 ], tiltedDirection[ 2 ] );
		const tiltedSide: Vec3 = [ placement.side[ 0 ] * Math.cos( roll ), Math.sin( roll ), placement.side[ 2 ] * Math.cos( roll ) ];
		addBentLeaf( builder, {
			base: leafBase,
			direction: [ tiltedDirection[ 0 ] / directionLength, tiltedDirection[ 1 ] / directionLength, tiltedDirection[ 2 ] / directionLength ],
			side: tiltedSide,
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
	const lod0 = buildPumpkinMesh( seed, height, [ 1, 1, 1 ], [ 1, 1, 1 ], [ 1, 1, 1 ], detail );
	fitCropMeshes( [ lod0 ], height );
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
		bounds: { radius: getCropBoundsRadius( lod0 ), height },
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
