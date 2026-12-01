import { createRandom } from '../random';
import { hexToLinear, linearToSrgbByte } from '../color';
import type { TextureData } from '../types';

const CROP_LEAF_TEXTURE_SIZE = 256;

function clamp( value: number, minimum: number, maximum: number ): number {

	return Math.max( minimum, Math.min( maximum, value ) );

}

function createLayer(): Uint8Array {

	return new Uint8Array( CROP_LEAF_TEXTURE_SIZE * CROP_LEAF_TEXTURE_SIZE * 4 );

}

function paintGray( data: Uint8Array, x: number, y: number, value: number ): void {

	if ( x < 0 || y < 0 || x >= CROP_LEAF_TEXTURE_SIZE || y >= CROP_LEAF_TEXTURE_SIZE ) return;

	const offset = ( y * CROP_LEAF_TEXTURE_SIZE + x ) * 4;
	const byte = Math.round( clamp( value, 0, 1 ) * 255 );
	data[ offset ] = byte;
	data[ offset + 1 ] = byte;
	data[ offset + 2 ] = byte;
	data[ offset + 3 ] = 255;

}

function makeTexture( data: Uint8Array ): TextureData {

	return { width: CROP_LEAF_TEXTURE_SIZE, height: CROP_LEAF_TEXTURE_SIZE, data };

}

function makeCarrotRootTexture( data: Uint8Array ): TextureData {

	return { ...makeTexture( data ), wrapS: 'repeat', wrapT: 'clamp' };

}

function fraction( value: number ): number {

	return value - Math.floor( value );

}

function wrapSigned( value: number ): number {

	return value - Math.floor( value + 0.5 );

}

function createWrappedNoiseGrid( random: ReturnType<typeof createRandom>, columns: number, rows: number ): Float32Array {

	const values = new Float32Array( columns * ( rows + 1 ) );
	for ( let index = 0; index < values.length; index ++ ) values[ index ] = random.next();
	return values;

}

function sampleWrappedNoise( values: Float32Array, columns: number, rows: number, u: number, v: number ): number {

	const wrappedU = ( u - Math.floor( u ) ) * columns;
	const x0 = Math.floor( wrappedU );
	const x1 = ( x0 + 1 ) % columns;
	const tx = wrappedU - x0;
	const vertical = clamp( v, 0, 1 ) * rows;
	const y0 = Math.min( rows - 1, Math.floor( vertical ) );
	const y1 = y0 + 1;
	const ty = vertical - y0;
	const smoothX = tx * tx * ( 3 - 2 * tx );
	const smoothY = ty * ty * ( 3 - 2 * ty );
	const top = values[ y0 * columns + x0 ]! + ( values[ y0 * columns + x1 ]! - values[ y0 * columns + x0 ]! ) * smoothX;
	const bottom = values[ y1 * columns + x0 ]! + ( values[ y1 * columns + x1 ]! - values[ y1 * columns + x0 ]! ) * smoothX;
	return top + ( bottom - top ) * smoothY;

}

function srgbByteToLinear( value: number ): number {

	const normalized = value / 255;
	return normalized <= 0.04045 ? normalized / 12.92 : ( ( normalized + 0.055 ) / 1.055 ) ** 2.4;

}

function smoothstep( edge0: number, edge1: number, value: number ): number {

	const t = clamp( ( value - edge0 ) / ( edge1 - edge0 ), 0, 1 );
	return t * t * ( 3 - 2 * t );

}

function distanceToSegment( x: number, y: number, x0: number, y0: number, x1: number, y1: number ): number {

	const dx = x1 - x0;
	const dy = y1 - y0;
	const lengthSquared = dx * dx + dy * dy;
	const along = clamp( ( ( x - x0 ) * dx + ( y - y0 ) * dy ) / lengthSquared, 0, 1 );
	return Math.hypot( x - ( x0 + dx * along ), y - ( y0 + dy * along ) );

}

function distanceToCurvedVein( x: number, y: number, startY: number, endY: number, controlX: number, endX: number ): number {

	const t = clamp( ( y - startY ) / ( endY - startY ), 0, 1 );
	const inverse = 1 - t;
	const curveX = 2 * inverse * t * controlX + t * t * endX;
	const curveY = startY + ( endY - startY ) * t;
	return Math.hypot( x - curveX, y - curveY );

}

// 脈の先は丸く止めず、先へ向かって細く消す。距離は先端で端点からの距離になり、丸い点と輪が描かれた。
function curvedVeinTipFade( y: number, startY: number, endY: number ): number {

	const t = ( y - startY ) / ( endY - startY );
	return 1 - smoothstep( 0.7, 1, t );

}

export function createCabbageLeafTextures( seed: number ): { color: TextureData } {

	// 実物のキャベツの外葉: 丸く幅広で縁が波打ち、付け根は太く白っぽい主脈。側脈は主脈から弧を描いて縁へ向かい、途中で二股に分かれる。
	// 塗りは明暗 2〜3 段のなめらかなグラデーション（stylized）。v = 0 が付け根、v = 1 が葉先。
	const random = createRandom( seed * 37 + 11 );
	const phase = random.range( 0, Math.PI * 2 );
	const size = CROP_LEAF_TEXTURE_SIZE;
	const data = createLayer();
	const baseY = 0.05;
	const tipY = 0.955;
	const getCenterU = ( progress: number ): number => 0.5 + 0.01 * Math.sin( progress * Math.PI * 2 + phase );
	const getHalfWidth = ( progress: number ): number => {

		// 付け根は細い葉柄、半分より上で最も広く、葉先は丸い。縁は大小 2 つの波で波打つ。
		const lower = 0.06 + 0.4 * Math.pow( smoothstep( 0, 0.45, progress ), 0.6 );
		const upper = 0.46 * Math.sqrt( Math.max( 0, 1 - Math.pow( ( progress - 0.45 ) / 0.55, 2 ) ) );
		const width = progress < 0.45 ? lower : upper;
		const ruffle = 1 + 0.04 * Math.sin( progress * 23 + phase ) + 0.022 * Math.sin( progress * 51 - phase * 2 );
		return width * ruffle;

	};
	// 葉脈の明るさを別の層に筆で描き、あとで面の色に足す。
	const veinLayer = new Float32Array( size * size );
	const paintVein = ( points: [ number, number ][], startWidth: number, endWidth: number, strength: number ): void => {

		for ( let index = 0; index + 1 < points.length; index ++ ) {

			const [ x0, y0 ] = points[ index ]!;
			const [ x1, y1 ] = points[ index + 1 ]!;
			const t = ( index + 0.5 ) / ( points.length - 1 );
			const width = ( startWidth + ( endWidth - startWidth ) * t ) * size;
			const fade = strength * ( 1 - 0.6 * t );
			const minimumX = Math.max( 1, Math.floor( Math.min( x0, x1 ) * size - width - 2 ) );
			const maximumX = Math.min( size - 2, Math.ceil( Math.max( x0, x1 ) * size + width + 2 ) );
			const minimumY = Math.max( 1, Math.floor( Math.min( y0, y1 ) * size - width - 2 ) );
			const maximumY = Math.min( size - 2, Math.ceil( Math.max( y0, y1 ) * size + width + 2 ) );

			for ( let y = minimumY; y <= maximumY; y ++ ) {
				for ( let x = minimumX; x <= maximumX; x ++ ) {

					const distance = distanceToSegment( x + 0.5, y + 0.5, x0 * size, y0 * size, x1 * size, y1 * size );
					const value = fade * ( 1 - smoothstep( width * 0.55, width + 0.8, distance ) );
					const offset = y * size + x;
					if ( value > veinLayer[ offset ]! ) veinLayer[ offset ] = value;

				}
			}

		}

	};
	const midribAt = ( progress: number ): [ number, number ] => [ getCenterU( progress ), baseY + ( tipY - baseY ) * progress ];

	// 主脈: 付け根で太く、葉先へ細くなって消える。
	paintVein( Array.from( { length: 24 }, ( _, index ) => midribAt( index / 23 * 0.86 ) ), 0.03, 0.006, 1 );

	// 側脈: 左右に 6 本ずつ。主脈から斜め上へ出て外へ弧を描き、途中で二股に分かれて縁の手前で消える。
	for ( const side of [ - 1, 1 ] ) {
		for ( let index = 0; index < 7; index ++ ) {

			const startProgress = 0.05 + index * 0.105 + random.range( - 0.012, 0.012 );
			const [ startU, startV ] = midribAt( startProgress );
			const reachProgress = Math.min( 0.95, startProgress + 0.24 );
			const reach = getHalfWidth( reachProgress ) * random.range( 0.8, 0.88 );
			// 上の側脈ほど葉先へ向かって立つ。
			const rise = reach * ( 0.8 + index * 0.1 );
			const vein: [ number, number ][] = [];

			for ( let step = 0; step <= 10; step ++ ) {

				const s = step / 10;
				// 実物の側脈: 主脈から斜め上へほぼまっすぐ縁まで伸び、縁の手前でわずかに外へ寝る。
				vein.push( [ startU + side * reach * s, startV + rise * s * ( 1.25 - 0.25 * s ) * 0.6 ] );

			}

			paintVein( vein, 0.012, 0.004, 0.75 );
			// 途中から葉先側へもう 1 本分かれる。
			const fork = vein[ 5 ]!;
			const branch: [ number, number ][] = [];

			for ( let step = 0; step <= 5; step ++ ) {

				const s = step / 5;
				branch.push( [ fork[ 0 ] + side * reach * 0.38 * s, fork[ 1 ] + rise * 0.42 * s * ( 1.4 - s * 0.4 ) ] );

			}

			paintVein( branch, 0.004, 0.0025, 0.35 );

		}
	}

	for ( let y = 1; y < size - 1; y ++ ) {

		const v = ( y + 0.5 ) / size;
		const progress = ( v - baseY ) / ( tipY - baseY );
		if ( progress < 0 || progress > 1 ) continue;
		const halfWidth = getHalfWidth( progress );
		const center = getCenterU( progress );

		for ( let x = 1; x < size - 1; x ++ ) {

			const u = ( x + 0.5 ) / size;
			const across = Math.abs( u - center ) / halfWidth;
			if ( across >= 1 ) continue;

			// 付け根と主脈の近くは明るく、縁と葉先へ向かってゆるやかに濃くする（輪郭線は描かない）。
			const baseGlow = 0.12 * ( 1 - smoothstep( 0, 0.45, progress ) ) * ( 1 - smoothstep( 0, 0.7, across ) );
			const body = 0.7 - 0.1 * smoothstep( 0.25, 1, across ) - 0.05 * smoothstep( 0.4, 1, progress );
			const vein = veinLayer[ y * size + x ]!;
			paintGray( data, x, y, body + baseGlow + vein * ( 0.95 - body - baseGlow ) * 0.8 );

		}

	}

	return { color: makeTexture( data ) };

}

export function createCabbageHeadTextures( seed: number ): { color: TextureData } {

	const random = createRandom( seed * 39 + 17 );
	const phase = random.range( - 0.018, 0.018 );
	const sweepDirection = random.range( 0, 1 ) < 0.5 ? - 1 : 1;
	const sweep = sweepDirection * random.range( 0.07, 0.11 );
	const bow = sweepDirection * random.range( 0.018, 0.03 );
	const wavePhase = random.range( 0, Math.PI * 2 );
	const data = createLayer();
	const getCenterU = ( leaf: number, progress: number ): number => {

		const anchor = leaf === 0 ? 0.25 : 0.75;
		const rawU = anchor + phase + sweep * progress + bow * Math.sin( Math.PI * progress ) + 0.006 * Math.sin( Math.PI * 2 * progress + wavePhase );
		const topMerge = smoothstep( 0.76, 0.995, progress );
		return fraction( 0.5 + wrapSigned( rawU - 0.5 ) * ( 1 - topMerge ) );

	};
	const getHalfWidth = ( progress: number ): number => {

		return 0.285 * ( 1 - 0.9 * smoothstep( 0.8, 1, progress ) );

	};
	const sideVeinsByLeaf: Array<Array<{ start: number; end: number; startU: number; controlX: number; endX: number }>> = [];

	for ( let leaf = 0; leaf < 2; leaf ++ ) {

		const sideVeins: Array<{ start: number; end: number; startU: number; controlX: number; endX: number }> = [];

		for ( let vein = 0; vein < 6; vein ++ ) {

			const start = 0.12 + vein * 0.105;
			const end = start + 0.145;
			const startU = getCenterU( leaf, start );
			const baseEndX = wrapSigned( getCenterU( leaf, end ) - startU );
			const controlProgress = ( start + end ) * 0.5;

			for ( const side of [ - 1, 1 ] ) {

				const endX = baseEndX + side * getHalfWidth( end ) * 0.76;
				const controlX = baseEndX * 0.5 + side * getHalfWidth( controlProgress ) * 0.14;
				sideVeins.push( { start, end, startU, controlX, endX } );

			}

		}

		sideVeinsByLeaf.push( sideVeins );

	}

	for ( let y = 0; y < CROP_LEAF_TEXTURE_SIZE; y ++ ) {

		const v = y / ( CROP_LEAF_TEXTURE_SIZE - 1 );
		const progress = clamp( ( v - 0.025 ) / 0.95, 0, 1 );
		const veinFade = 1 - smoothstep( 0.82, 0.97, progress );
		const leafUs = [ getCenterU( 0, progress ), getCenterU( 1, progress ) ];
		const edgeUs = [ fraction( leafUs[ 0 ]! + getHalfWidth( progress ) ), fraction( leafUs[ 1 ]! + getHalfWidth( progress ) ) ];

		for ( let x = 0; x < CROP_LEAF_TEXTURE_SIZE - 1; x ++ ) {

			const u = x / ( CROP_LEAF_TEXTURE_SIZE - 1 );
			let value = 0.62 + 0.2 * smoothstep( 0.06, 0.78, progress );
			let closestLeaf = 0;
			let across = 1;

			for ( let leaf = 0; leaf < 2; leaf ++ ) {

				const distance = wrapSigned( u - leafUs[ leaf ]! );
				if ( Math.abs( distance ) >= Math.abs( across ) ) continue;
				closestLeaf = leaf;
				across = distance;

			}

			const panelShade = closestLeaf === 0 ? 0.012 : - 0.008;
			value += panelShade * Math.sin( Math.PI * progress ) + 0.018 * ( 1 - Math.min( 1, Math.abs( across ) / 0.2 ) );

			let edgeLight = 0;
			let edgeShadow = 0;

			for ( let edge = 0; edge < 2; edge ++ ) {

				const distance = wrapSigned( u - edgeUs[ edge ]! );
				const positive = Math.max( 0, distance );
				const negative = Math.max( 0, - distance );
				edgeLight = Math.max( edgeLight, smoothstep( 0.001, 0.004, positive ) * ( 1 - smoothstep( 0.006, 0.014, positive ) ) );
				edgeShadow = Math.max( edgeShadow, smoothstep( 0.001, 0.003, negative ) * ( 1 - smoothstep( 0.004, 0.011, negative ) ) );

			}

			const edgeFade = 1 - smoothstep( 0.9, 1, progress );
			value += ( edgeLight * 0.18 - edgeShadow * 0.12 ) * edgeFade;

			const midribDistance = Math.abs( wrapSigned( u - leafUs[ closestLeaf ]! ) );
			const midrib = 1 - smoothstep( 0.003, 0.007, midribDistance );
			value += midrib * veinFade * 0.16;

			let sideVeins = 0;

			for ( const vein of sideVeinsByLeaf[ closestLeaf ]! ) {

				const localX = wrapSigned( u - vein.startU );
				const distance = distanceToCurvedVein( localX, progress, vein.start, vein.end, vein.controlX, vein.endX );
				sideVeins = Math.max( sideVeins, 1 - smoothstep( 0.002, 0.0055, distance ) );

			}

			value += sideVeins * veinFade * 0.13;

			const topSeam = ( 1 - smoothstep( 0.004, 0.011, Math.abs( wrapSigned( u - 0.5 ) ) ) ) * smoothstep( 0.88, 0.96, progress ) * ( 1 - smoothstep( 0.985, 1, progress ) );
			value -= topSeam * 0.07;

			const offset = ( y * CROP_LEAF_TEXTURE_SIZE + x ) * 4;
			const byte = Math.round( clamp( value, 0, 1 ) * 255 );
			data[ offset ] = byte;
			data[ offset + 1 ] = byte;
			data[ offset + 2 ] = byte;
			data[ offset + 3 ] = 255;

		}

		const first = y * CROP_LEAF_TEXTURE_SIZE * 4;
		const last = ( y * CROP_LEAF_TEXTURE_SIZE + CROP_LEAF_TEXTURE_SIZE - 1 ) * 4;
		data[ last ] = data[ first ]!;
		data[ last + 1 ] = data[ first + 1 ]!;
		data[ last + 2 ] = data[ first + 2 ]!;
		data[ last + 3 ] = 255;

	}

	return { color: makeTexture( data ) };

}

export function createPumpkinLeafTextures( seed: number ): { color: TextureData } {

	const random = createRandom( seed * 41 + 19 );
	const phase = random.range( 0, Math.PI * 2 );
	const data = createLayer();
	// 実物のカボチャの葉（写真）を簡略化した形。付け根を中心に、前・左右・後ろ左右の 5 つの浅い裂片が葉脈の先でゆるくとがり、
	// 縁には細かいぎざぎざ。付け根から後ろの縁へは、左右の耳が寄り合った細い割れ目が入る。
	const rootProgress = 0.375;
	// 葉脈の向き（前を 0 として時計回りのラジアン）と、その方向の葉の半径。
	const lobes: Array<{ angle: number; radius: number }> = [
		{ angle: 0, radius: 0.6 },
		{ angle: - 1.25, radius: 0.5 },
		{ angle: 1.25, radius: 0.5 },
		{ angle: - 2.6, radius: 0.42 },
		{ angle: 2.6, radius: 0.42 },
	];
	const lobeJitter = lobes.map( () => random.range( 0.96, 1.04 ) );
	const slitHalfAngle = 0.07;
	const outline: Array<[ number, number ]> = [];
	const outlineSamples = 220;
	outline.push( [ - 0.006, rootProgress + 0.012 ] );

	for ( let sample = 0; sample <= outlineSamples; sample ++ ) {

		const angle = - Math.PI + slitHalfAngle + ( Math.PI * 2 - slitHalfAngle * 2 ) * sample / outlineSamples;
		let radius = 0;
		let weight = 0;
		let point = 0;
		let nearest = 0;

		for ( let lobe = 0; lobe < lobes.length; lobe ++ ) {

			const difference = Math.abs( wrapSigned( ( angle - lobes[ lobe ]!.angle ) / ( Math.PI * 2 ) ) ) * Math.PI * 2;
			const influence = Math.exp( - difference * difference * 3 );
			radius += lobes[ lobe ]!.radius * lobeJitter[ lobe ]! * influence;
			weight += influence;
			// 葉脈の先だけ少しとがらせる。
			point = Math.max( point, Math.pow( Math.max( 0, 1 - difference / 0.32 ), 2 ) );
			nearest = Math.max( nearest, Math.exp( - difference * difference * 7 ) );

		}

		// 裂片の間は浅く凹ませ、葉脈の先は少しとがらせる。
		radius = radius / weight * ( 0.8 + 0.14 * nearest + 0.08 * point );
		// 縁の細かいぎざぎざ（のこぎり状の小さな歯）とゆるい波。
		const teeth = Math.abs( fraction( sample * 0.11 + phase ) - 0.5 ) * 2;
		radius *= 1 - 0.03 * teeth + 0.01 * Math.sin( angle * 11 + phase );
		// 割れ目の近くは耳を少し丸めて寄せる。
		const nearSlit = 1 - smoothstep( 0, 0.5, Math.PI - Math.abs( angle ) );
		radius *= 1 - 0.08 * nearSlit;
		const x = Math.sin( angle ) * radius;
		const y = rootProgress + Math.cos( angle ) * radius;
		outline.push( [ clamp( x, - 0.455, 0.455 ), clamp( y, 0.045, 0.955 ) ] );

	}

	outline.push( [ 0.006, rootProgress + 0.012 ] );

	const rootY = rootProgress;
	const veins = lobes.map( ( lobe, index ) => {

		const length = lobe.radius * lobeJitter[ index ]! * 0.86;
		const endX = Math.sin( lobe.angle ) * length;
		return { endY: rootY + Math.cos( lobe.angle ) * length, endX, controlX: endX * 0.45 };

	} );
	const veinPolylines = veins.map( ( vein ) => Array.from( { length: 17 }, ( _, index ) => {

		const t = index / 16;
		return [ 2 * ( 1 - t ) * t * vein.controlX + t * t * vein.endX, rootY + ( vein.endY - rootY ) * t ] as [ number, number ];

	} ) );
	const sideVeins: Array<{ start: [ number, number ]; end: [ number, number ] }> = [];

	for ( const vein of veins ) {

		const progressValues = [ 0.25, 0.42, 0.58, 0.74 ];

		for ( let index = 0; index < progressValues.length; index ++ ) {

			const progress = progressValues[ index ]! + random.range( - 0.03, 0.03 );
			const inverse = 1 - progress;
			const y = rootY + ( vein.endY - rootY ) * progress;
			const x = 2 * inverse * progress * vein.controlX + progress * progress * vein.endX;
			// 主脈の向きに対して斜め前へ、左右交互に出す。
			const directionX = 2 * inverse * vein.controlX + 2 * progress * ( vein.endX - vein.controlX );
			const directionY = vein.endY - rootY;
			const length = Math.hypot( directionX, directionY );
			const forwardX = directionX / length;
			const forwardY = directionY / length;
			const side = index % 2 === 0 ? 1 : - 1;
			// 側脈は斜め前へ長めに伸ばし、縁の近くまで届かせる。
			const sideLength = 0.13 * ( 1 - progress * 0.65 );
			sideVeins.push( { start: [ x, y ], end: [ x + ( - forwardY * side * 0.55 + forwardX * 0.84 ) * sideLength, y + ( forwardX * side * 0.55 + forwardY * 0.84 ) * sideLength ] } );

		}

	}

	for ( let y = 1; y < CROP_LEAF_TEXTURE_SIZE - 1; y ++ ) {

		const progress = ( y + 0.5 ) / ( CROP_LEAF_TEXTURE_SIZE - 1 );
		const intersections: number[] = [];

		for ( let edge = 0; edge < outline.length; edge ++ ) {

			const start = outline[ edge ]!;
			const end = outline[ ( edge + 1 ) % outline.length ]!;
			if ( ( start[ 1 ] > progress ) === ( end[ 1 ] > progress ) ) continue;

			intersections.push( start[ 0 ] + ( progress - start[ 1 ] ) / ( end[ 1 ] - start[ 1 ] ) * ( end[ 0 ] - start[ 0 ] ) );

		}

		intersections.sort( ( a, b ) => a - b );

		for ( let interval = 0; interval + 1 < intersections.length; interval += 2 ) {

			const left = intersections[ interval ]!;
			const right = intersections[ interval + 1 ]!;
			const startX = Math.max( 1, Math.ceil( ( 0.5 + left ) * ( CROP_LEAF_TEXTURE_SIZE - 1 ) - 0.5 ) );
			const endX = Math.min( CROP_LEAF_TEXTURE_SIZE - 2, Math.floor( ( 0.5 + right ) * ( CROP_LEAF_TEXTURE_SIZE - 1 ) - 0.5 ) );

			for ( let x = startX; x <= endX; x ++ ) {

				const xOffset = ( x + 0.5 ) / ( CROP_LEAF_TEXTURE_SIZE - 1 ) - 0.5;
				let primaryVeinLight = 0;

				for ( const polyline of veinPolylines ) {

					for ( let point = 0; point + 1 < polyline.length; point ++ ) {

						const start = polyline[ point ]!;
						const end = polyline[ point + 1 ]!;
						const distance = distanceToSegment( xOffset, progress, start[ 0 ], start[ 1 ], end[ 0 ], end[ 1 ] );
						// 主脈は付け根で太く、先で細い。
						const width = 0.011 - 0.006 * point / ( polyline.length - 1 );
						primaryVeinLight = Math.max( primaryVeinLight, 1 - smoothstep( width * 0.4, width, distance ) );

					}

				}

				let sideVeinLight = 0;

				for ( const vein of sideVeins ) {

					const distance = distanceToSegment( xOffset, progress, vein.start[ 0 ], vein.start[ 1 ], vein.end[ 0 ], vein.end[ 1 ] );
					sideVeinLight = Math.max( sideVeinLight, 1 - smoothstep( 0.002, 0.006, distance ) );

				}

				const across = Math.min( xOffset - left, right - xOffset );
				const edgeTone = ( 1 - smoothstep( 0.004, 0.028, across ) ) * 0.045;
				const baseTone = 0.73 + 0.065 * ( 1 - progress ) + Math.sin( progress * Math.PI * 2 + phase ) * 0.008;
				const value = baseTone + primaryVeinLight * 0.19 + sideVeinLight * 0.08 - edgeTone;
				paintGray( data, x, y, value );

			}

		}

	}

	return { color: makeTexture( data ) };

}

export function createCarrotLeafTextures( seed: number ): { color: TextureData } {

	const random = createRandom( seed * 43 + 23 );
	const data = createLayer();
	const centerX = CROP_LEAF_TEXTURE_SIZE * 0.5;
	const axisSway = ( progress: number ): number => 2.8 * Math.sin( Math.PI * progress ) + 1.2 * Math.sin( progress * Math.PI * 2 + seed * 0.7 );
	// 軸が板の下端を横切る位置を、板の幅の中央（茎の管の先の真上）にそろえる。ずれると茎と軸が横に食い違って見えた。
	const edgeProgress = ( 299 - ( CROP_LEAF_TEXTURE_SIZE - 1 ) ) / 205;
	const pointAt = ( progress: number ): [ number, number ] => [
		centerX + axisSway( progress ) - axisSway( edgeProgress ),
		299 - progress * 205,
	];
	const paintCarrotTone = ( x: number, y: number, tone: number, axis = false ): void => {

		if ( x < 0 || y < 0 || x >= CROP_LEAF_TEXTURE_SIZE || y >= CROP_LEAF_TEXTURE_SIZE ) return;

		const offset = ( y * CROP_LEAF_TEXTURE_SIZE + x ) * 4;
		const redScale = axis ? 0.96 : 0.9;
		const blueScale = axis ? 0.88 : 0.86;
		data[ offset ] = Math.round( clamp( tone * redScale, 0, 1 ) * 255 );
		data[ offset + 1 ] = Math.round( clamp( tone, 0, 1 ) * 255 );
		data[ offset + 2 ] = Math.round( clamp( tone * blueScale, 0, 1 ) * 255 );
		data[ offset + 3 ] = 255;

	};
	const paintStroke = ( points: [ number, number ][], startWidth: number, endWidth: number, tone: number, axis = false ): void => {

		const segmentCount = points.length - 1;

		for ( let segment = 0; segment < segmentCount; segment ++ ) {

			const start = points[ segment ]!;
			const end = points[ segment + 1 ]!;
			const width = startWidth + ( endWidth - startWidth ) * ( segment + 0.5 ) / segmentCount;
			const minimumX = Math.max( 1, Math.floor( Math.min( start[ 0 ], end[ 0 ] ) - width - 1 ) );
			const maximumX = Math.min( CROP_LEAF_TEXTURE_SIZE - 2, Math.ceil( Math.max( start[ 0 ], end[ 0 ] ) + width + 1 ) );
			const minimumY = Math.max( 1, Math.floor( Math.min( start[ 1 ], end[ 1 ] ) - width - 1 ) );
			const maximumY = Math.min( CROP_LEAF_TEXTURE_SIZE - 2, Math.ceil( Math.max( start[ 1 ], end[ 1 ] ) + width + 1 ) );

			for ( let y = minimumY; y <= maximumY; y ++ ) {
				for ( let x = minimumX; x <= maximumX; x ++ ) {
					if ( distanceToSegment( x + 0.5, y + 0.5, start[ 0 ], start[ 1 ], end[ 0 ], end[ 1 ] ) <= width ) paintCarrotTone( x, y, tone, axis );
				}
			}

		}

	};
	const paintLeaflet = ( start: [ number, number ], end: [ number, number ], width: number, tone: number, bend: number ): void => {

		const dx = end[ 0 ] - start[ 0 ];
		const dy = end[ 1 ] - start[ 1 ];
		const lengthSquared = dx * dx + dy * dy;
		if ( lengthSquared <= 1 ) return;

		const length = Math.sqrt( lengthSquared );
		const normalX = - dy / length;
		const normalY = dx / length;
		const padding = width + Math.abs( bend ) + 1;
		const minimumX = Math.max( 1, Math.floor( Math.min( start[ 0 ], end[ 0 ] ) - padding ) );
		const maximumX = Math.min( CROP_LEAF_TEXTURE_SIZE - 2, Math.ceil( Math.max( start[ 0 ], end[ 0 ] ) + padding ) );
		const minimumY = Math.max( 1, Math.floor( Math.min( start[ 1 ], end[ 1 ] ) - padding ) );
		const maximumY = Math.min( CROP_LEAF_TEXTURE_SIZE - 2, Math.ceil( Math.max( start[ 1 ], end[ 1 ] ) + padding ) );

		for ( let y = minimumY; y <= maximumY; y ++ ) {
			for ( let x = minimumX; x <= maximumX; x ++ ) {

				const px = x + 0.5 - start[ 0 ];
				const py = y + 0.5 - start[ 1 ];
				const along = ( px * dx + py * dy ) / lengthSquared;
				if ( along <= 0 || along >= 1 ) continue;

				const curvedCenter = bend * Math.sin( Math.PI * along );
				const across = Math.abs( px * normalX + py * normalY - curvedCenter );
				const halfWidth = width * Math.pow( Math.sin( Math.PI * along ), 0.78 ) * ( 0.42 + 0.58 * along );
				if ( across <= halfWidth ) paintCarrotTone( x, y, tone );

			}
		}

	};
	const createFanVariation = ( count: number ) => {

		const firstSplit = random.int( 0, count - 1 );
		const secondSplit = ( firstSplit + random.int( 1, count - 1 ) ) % count;

		return {
			angleOffsets: Array.from( { length: count }, () => random.range( - 0.025, 0.025 ) ),
			bends: Array.from( { length: count }, () => random.range( - 1.7, 1.7 ) ),
			lengthFactors: Array.from( { length: count }, () => random.range( 0.96, 1.04 ) ),
			splitIndices: new Set( [ firstSplit, secondSplit ] ),
			tones: Array.from( { length: count }, () => random.range( 0.72, 0.83 ) ),
			widthDivisors: Array.from( { length: count }, () => random.range( 10.5, 12.5 ) ),
		};

	};
	const drawFan = (
		hub: [ number, number ],
		centerAngle: number,
		side: number,
		spread: number,
		length: number,
		variation: ReturnType<typeof createFanVariation>,
	): void => {

		const fanSide = side === 0 ? 1 : side;
		const half = ( variation.lengthFactors.length - 1 ) * 0.5;

		for ( let leaflet = 0; leaflet < variation.lengthFactors.length; leaflet ++ ) {

			const position = half === 0 ? 0 : ( leaflet - half ) / half;
			const angle = centerAngle + fanSide * ( position * spread + variation.angleOffsets[ leaflet ]! );
			const leafletLength = length * variation.lengthFactors[ leaflet ]! * ( 1 - Math.abs( position ) * 0.12 );
			const directionX = Math.cos( angle );
			const directionY = Math.sin( angle );
			const tip: [ number, number ] = [ hub[ 0 ] + directionX * leafletLength, hub[ 1 ] + directionY * leafletLength ];
			const width = leafletLength / variation.widthDivisors[ leaflet ]!;
			const bend = fanSide * variation.bends[ leaflet ]!;

			paintLeaflet( hub, tip, width, variation.tones[ leaflet ]!, bend );

			if ( variation.splitIndices.has( leaflet ) ) {

				const forkBase: [ number, number ] = [ hub[ 0 ] + directionX * leafletLength * 0.79, hub[ 1 ] + directionY * leafletLength * 0.79 ];
				const forkLength = leafletLength * 0.22;

				for ( const forkSide of [ - 1, 1 ] ) {

					const forkAngle = angle + fanSide * forkSide * 0.18;
					const forkTip: [ number, number ] = [ forkBase[ 0 ] + Math.cos( forkAngle ) * forkLength, forkBase[ 1 ] + Math.sin( forkAngle ) * forkLength ];
					paintLeaflet( forkBase, forkTip, width * 0.4, variation.tones[ leaflet ]! * 0.96, bend * 0.25 );

				}

			}

		}

	};

	const tierCount = random.int( 2, 3 );

	for ( let tier = 0; tier < tierCount; tier ++ ) {

		const tierPosition = tier / ( tierCount - 1 );
		const baseProgress = 0.46 + tierPosition * 0.31 + random.range( - 0.006, 0.006 );
		const base = pointAt( baseProgress );
		const openingAngle = random.range( 0.68, 0.88 );
		const spread = random.range( 0.43, 0.57 );
		const petioleLength = ( 16 - tierPosition * 4 ) * random.range( 0.96, 1.04 );
		const fanLength = ( 68 - tierPosition * 18 ) * random.range( 0.96, 1.04 );
		const variation = createFanVariation( random.int( 5, 9 ) );

		for ( const side of [ - 1, 1 ] ) {

			const branchAngle = - Math.PI * 0.5 + side * openingAngle;
			const hub: [ number, number ] = [
				base[ 0 ] + Math.cos( branchAngle ) * petioleLength,
				base[ 1 ] + Math.sin( branchAngle ) * petioleLength,
			];
			paintStroke( [ base, hub ], 1.45, 0.9, 0.86, true );
			drawFan( hub, branchAngle, side, spread, fanLength, variation );

		}

	}

	const terminalBase = pointAt( 0.95 );
	const terminalVariation = createFanVariation( random.int( 5, 9 ) );
	drawFan( terminalBase, - Math.PI * 0.5, 0, random.range( 0.62, 0.76 ), random.range( 48, 55 ), terminalVariation );

	const mainPoints = Array.from( { length: 33 }, ( _value, index ) => pointAt( index / 32 * 0.95 ) );
	// 板の下端での太さを、そこに重なる茎の管より少し細くする（板の平らな下端が管に隠れる）。
	paintStroke( mainPoints, 2.5, 1.1, 0.99, true );

	for ( let edge = 0; edge < CROP_LEAF_TEXTURE_SIZE; edge ++ ) {

		for ( const index of [ edge * 4, ( ( CROP_LEAF_TEXTURE_SIZE - 1 ) * CROP_LEAF_TEXTURE_SIZE + edge ) * 4, ( edge * CROP_LEAF_TEXTURE_SIZE ) * 4, ( edge * CROP_LEAF_TEXTURE_SIZE + CROP_LEAF_TEXTURE_SIZE - 1 ) * 4 ] ) {
			data[ index ] = 0;
			data[ index + 1 ] = 0;
			data[ index + 2 ] = 0;
			data[ index + 3 ] = 0;
		}

	}

	return { color: makeTexture( data ) };

}

export function createCarrotRootColorTexture( seed: number, rootColor: number ): TextureData {

	return buildCarrotRootTextures( seed, rootColor, false ).color;

}

export function createCarrotRootTextures( seed: number, rootColor: number ): { color: TextureData; normal: TextureData } {

	const textures = buildCarrotRootTextures( seed, rootColor, true );
	return { color: textures.color, normal: textures.normal! };

}

function buildCarrotRootTextures( seed: number, rootColor: number, includeNormal: boolean ): { color: TextureData; normal?: TextureData } {

	const random = createRandom( seed * 43 + 5 );
	const size = CROP_LEAF_TEXTURE_SIZE;
	const span = size - 1;
	const tones = new Float32Array( size * size );
	const soilCoverage = new Float32Array( size * size );
	const grooveDepression = includeNormal ? new Float32Array( size * size ) : undefined;
	const soilGrooves: Array<{ centerV: number; centerU: number; halfArc: number; width: number; bend: number; bendPhase: number; bendFrequency: number; strength: number }> = [];
	const phase = random.range( 0, Math.PI * 2 );
	const secondaryPhase = random.range( 0, Math.PI * 2 );

	// 明暗と横溝はこれまでの根の地色を保ち、色だけを根色から合成する。
	for ( let y = 0; y < size; y ++ ) {

		const v = y / span;
		const shoulderShade = 0.085 * ( 1 - smoothstep( 0, 0.14, v ) );
		const lengthwiseShade = 0.014 * Math.sin( v * Math.PI * 2 + phase ) + 0.008 * Math.sin( v * Math.PI * 4 + secondaryPhase );

		for ( let x = 0; x < span; x ++ ) {

			const u = x / span;
			const longitudinalRidges = 0.012 * Math.sin( u * Math.PI * 2 * 4 + phase ) + 0.006 * Math.sin( u * Math.PI * 2 * 9 + secondaryPhase );
			tones[ y * size + x ] = 0.91 + lengthwiseShade + longitudinalRidges - shoulderShade;

		}

	}

	// 皮目は円周の一部だけに途切れ、間隔と弧の位置を少しずつ変える。
	let grooveV = 0.035;

	while ( grooveV < 0.94 ) {

		grooveV += random.range( 0.032, 0.056 );
		if ( grooveV >= 0.95 ) break;

		const groove = {
			centerV: grooveV,
			centerU: random.range( 0, 1 ),
			halfArc: random.range( 0.13, 0.29 ),
			width: random.range( 0.0035, 0.0065 ),
			bend: random.range( 0.001, 0.0022 ),
			bendPhase: random.range( 0, Math.PI * 2 ),
			bendFrequency: random.range( 2, 5 ),
			brightSide: random.range( 0, 1 ) < 0.5 ? - 1 : 1,
			brightOffset: random.range( 0.0045, 0.008 ),
			brightWidth: random.range( 0.0018, 0.0032 ),
		};
		const extent = groove.width * 1.5 + groove.brightOffset + groove.brightWidth * 2 + groove.bend;
		const minimumY = Math.max( 0, Math.floor( ( groove.centerV - extent ) * span ) );
		const maximumY = Math.min( size - 1, Math.ceil( ( groove.centerV + extent ) * span ) );
		const grooveHash = fraction( Math.sin( groove.centerV * 127.1 + groove.centerU * 311.7 + phase * 74.7 ) * 43758.5453 );

		if ( grooveHash > 0.38 ) {
			soilGrooves.push( {
				centerV: groove.centerV,
				centerU: groove.centerU + Math.sin( grooveHash * 19.3 ) * groove.halfArc * 0.16,
				halfArc: groove.halfArc * ( 0.52 + grooveHash * 0.36 ),
				width: groove.width,
				bend: groove.bend,
				bendPhase: groove.bendPhase,
				bendFrequency: groove.bendFrequency,
				strength: 0.48 + grooveHash * 0.4,
			} );
		}

		for ( let y = minimumY; y <= maximumY; y ++ ) {

			const v = y / span;

			for ( let x = 0; x < span; x ++ ) {

				const u = x / span;
				const distanceU = Math.abs( wrapSigned( u - groove.centerU ) );
				if ( distanceU >= groove.halfArc ) continue;

				const arcFade = 1 - smoothstep( groove.halfArc * 0.78, groove.halfArc, distanceU );
				const lineV = groove.centerV + groove.bend * Math.sin( u * Math.PI * 2 * groove.bendFrequency + groove.bendPhase );
				const signedDistanceV = v - lineV;
				const distanceV = Math.abs( signedDistanceV );
				const core = 1 - smoothstep( groove.width * 0.35, groove.width, distanceV );
				const highlightDistance = Math.abs( signedDistanceV - groove.brightSide * groove.brightOffset );
				const highlight = 1 - smoothstep( groove.brightWidth, groove.brightWidth * 2, highlightDistance );
				const offset = y * size + x;
				tones[ offset ] = tones[ offset ]! - core * arcFade * 0.25 + highlight * arcFade * 0.045;
				if ( grooveDepression !== undefined ) grooveDepression[ offset ] = Math.max( grooveDepression[ offset ]!, core * arcFade );

			}

		}

	}

	// fBm の低周波で土の芯を作り、高周波と画素ノイズで縁を粒に崩す。
	const soilRandom = createRandom( seed * 59 + 31 );
	const noiseOctaves = [
		{ values: createWrappedNoiseGrid( soilRandom, 8, 16 ), columns: 8, rows: 16, weight: 0.34 },
		{ values: createWrappedNoiseGrid( soilRandom, 16, 32 ), columns: 16, rows: 32, weight: 0.26 },
		{ values: createWrappedNoiseGrid( soilRandom, 32, 64 ), columns: 32, rows: 64, weight: 0.18 },
		{ values: createWrappedNoiseGrid( soilRandom, 64, 128 ), columns: 64, rows: 128, weight: 0.13 },
		{ values: createWrappedNoiseGrid( soilRandom, 128, 256 ), columns: 128, rows: 256, weight: 0.09 },
	];
	const rubbedNoise = createWrappedNoiseGrid( soilRandom, 18, 104 );
	const grainField = new Float32Array( size * size );

	for ( let y = 0; y < size; y ++ ) {

		const v = y / span;
		const surface = smoothstep( 0.05, 0.42, v );
		const depth = smoothstep( 0.42, 0.92, v );
		const threshold = 0.28 + surface * 0.1 + depth * 0.18;

		for ( let x = 0; x < span; x ++ ) {

			const u = x / span;
			const offset = y * size + x;
			let field = 0;

			for ( const octave of noiseOctaves ) {
				field += sampleWrappedNoise( octave.values, octave.columns, octave.rows, u, v ) * octave.weight;
			}

			// 横方向へ伸びたこすれ跡と、1〜2 テクセルの粒のまとまりを重ねる。
			const rubbed = sampleWrappedNoise( rubbedNoise, 18, 104, u, v );
			const fine = sampleWrappedNoise( noiseOctaves[ 4 ]!.values, 128, 256, u, v );
			const pixelNoise = soilRandom.next();
			field = field * 0.88 + rubbed * 0.12 + ( pixelNoise - 0.5 ) * 0.16;
			const grain = fine * 0.38 + pixelNoise * 0.62;
			grainField[ offset ] = grain;
			soilCoverage[ offset ] = ( 1 - smoothstep( threshold - 0.08, threshold + 0.07, field ) ) * 0.82
				+ ( 1 - smoothstep( threshold + 0.025, threshold + 0.22, field ) ) * 0.18;

		}

	}

	// 一部の横溝に土を残し、溝の中にも粒ごとの途切れを作る。
	for ( const groove of soilGrooves ) {

		const extent = groove.width * 1.5 + groove.bend;
		const minimumY = Math.max( 0, Math.floor( ( groove.centerV - extent ) * span ) );
		const maximumY = Math.min( size - 1, Math.ceil( ( groove.centerV + extent ) * span ) );

		for ( let y = minimumY; y <= maximumY; y ++ ) {

			const v = y / span;

			for ( let x = 0; x < span; x ++ ) {

				const u = x / span;
				const distanceU = Math.abs( wrapSigned( u - groove.centerU ) );
				if ( distanceU >= groove.halfArc ) continue;

				const arcFade = 1 - smoothstep( groove.halfArc * 0.76, groove.halfArc, distanceU );
				const lineV = groove.centerV + groove.bend * Math.sin( u * Math.PI * 2 * groove.bendFrequency + groove.bendPhase );
				const distanceV = Math.abs( v - lineV );
				const offset = y * size + x;
				const grooveCoverage = ( 1 - smoothstep( groove.width * 0.45, groove.width * 1.25, distanceV ) ) * arcFade * groove.strength * ( 0.58 + grainField[ offset ]! * 0.42 );
				soilCoverage[ offset ] = Math.max( soilCoverage[ offset ]!, grooveCoverage );

			}

		}

	}

	const rootLinear = hexToLinear( rootColor );
	const humusSoil = hexToLinear( 0x2e241b );
	const wetSoil = hexToLinear( 0x4a3a2c );
	const drySoil = hexToLinear( 0x7d6a55 );
	const sandSoil = hexToLinear( 0xa8987f );
	const data = createLayer();
	const normal = includeNormal ? createLayer() : undefined;
	const heightField = includeNormal ? new Float32Array( size * size ) : undefined;

	for ( let y = 0; y < size; y ++ ) {
		for ( let x = 0; x < span; x ++ ) {

			const offset = y * size + x;
			const coverage = soilCoverage[ offset ]!;
			const grayByte = Math.round( clamp( Math.max( 0.4, tones[ offset ]! ), 0, 1 ) * 255 );
			const grayLinear = srgbByteToLinear( grayByte );
			const soilVariant = soilRandom.next();
			const brightness = 0.75 + soilRandom.next() * 0.5;
			let soil = drySoil;

			if ( coverage >= 0.68 ) soil = soilVariant < 0.27 ? humusSoil : wetSoil;
			else if ( coverage >= 0.38 && soilVariant < 0.46 ) soil = wetSoil;
			if ( coverage >= 0.12 && soilRandom.next() < 0.007 ) soil = sandSoil;

			const soilRed = clamp( soil[ 0 ] * brightness, 0, 1 );
			const soilGreen = clamp( soil[ 1 ] * brightness, 0, 1 );
			const soilBlue = clamp( soil[ 2 ] * brightness, 0, 1 );
			const mixRed = rootLinear[ 0 ] * grayLinear * ( 1 - coverage ) + soilRed * coverage;
			const mixGreen = rootLinear[ 1 ] * grayLinear * ( 1 - coverage ) + soilGreen * coverage;
			const mixBlue = rootLinear[ 2 ] * grayLinear * ( 1 - coverage ) + soilBlue * coverage;
			const pixelOffset = offset * 4;
			data[ pixelOffset ] = linearToSrgbByte( mixRed );
			data[ pixelOffset + 1 ] = linearToSrgbByte( mixGreen );
			data[ pixelOffset + 2 ] = linearToSrgbByte( mixBlue );
			data[ pixelOffset + 3 ] = 255;

			if ( heightField !== undefined ) {
				heightField[ offset ] = coverage * ( 0.05 + grainField[ offset ]! * 0.2 ) - grooveDepression![ offset ]! * 0.1;
			}

		}

		const first = y * size * 4;
		const last = ( y * size + size - 1 ) * 4;
		data[ last ] = data[ first ]!;
		data[ last + 1 ] = data[ first + 1 ]!;
		data[ last + 2 ] = data[ first + 2 ]!;
		data[ last + 3 ] = 255;

	}

	if ( normal !== undefined && heightField !== undefined ) {

		const strength = 2.6;
		for ( let y = 0; y < size; y ++ ) {
			for ( let x = 0; x < span; x ++ ) {

				const index = y * size + x;
				const leftX = x === 0 ? span - 1 : x - 1;
				const rightX = x === span - 1 ? 0 : x + 1;
				const downY = Math.max( 0, y - 1 );
				const upY = Math.min( size - 1, y + 1 );
				const dx = ( heightField[ y * size + leftX ]! - heightField[ y * size + rightX ]! ) * strength;
				const dy = ( heightField[ downY * size + x ]! - heightField[ upY * size + x ]! ) * strength;
				const inverseLength = 1 / Math.sqrt( dx * dx + dy * dy + 1 );
				const pixelOffset = index * 4;
				normal[ pixelOffset ] = Math.round( ( dx * inverseLength * 0.5 + 0.5 ) * 255 );
				normal[ pixelOffset + 1 ] = Math.round( ( dy * inverseLength * 0.5 + 0.5 ) * 255 );
				normal[ pixelOffset + 2 ] = Math.round( ( inverseLength * 0.5 + 0.5 ) * 255 );
				normal[ pixelOffset + 3 ] = 255;

			}

			const first = y * size * 4;
			const last = ( y * size + size - 1 ) * 4;
			normal[ last ] = normal[ first ]!;
			normal[ last + 1 ] = normal[ first + 1 ]!;
			normal[ last + 2 ] = normal[ first + 2 ]!;
			normal[ last + 3 ] = 255;

		}

	}

	return normal === undefined ? { color: makeCarrotRootTexture( data ) } : { color: makeCarrotRootTexture( data ), normal: makeCarrotRootTexture( normal ) };

}
