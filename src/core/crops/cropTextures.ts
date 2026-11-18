import { createRandom } from '../random';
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

function fraction( value: number ): number {

	return value - Math.floor( value );

}

function wrapSigned( value: number ): number {

	return value - Math.floor( value + 0.5 );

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

	const random = createRandom( seed * 37 + 11 );
	const phase = random.range( 0, Math.PI * 2 );
	const data = createLayer();
	const getCenterU = ( progress: number ): number => 0.5 + 0.012 * Math.sin( progress * Math.PI * 2 + phase );
	const getHalfWidth = ( progress: number ): number => {

		const leafProgress = 0.045 + progress * 0.955;
		const roundedFan = Math.pow( Math.max( 0, Math.sin( Math.PI * leafProgress ) ), 0.72 );
		const baseTaper = 0.16 + 0.84 * smoothstep( 0, 0.24, progress );
		const broadWaves = 1 + 0.085 * Math.sin( Math.PI * 2 * ( progress * 3.5 ) + phase ) + 0.018 * Math.sin( Math.PI * 2 * ( progress * 10 ) - phase );
		return 0.44 * roundedFan * baseTaper * broadWaves;

	};
	type Vein = { startY: number; endY: number; startU: number; controlX: number; endX: number; side: number };
	const mainVeins: Vein[] = [];

	for ( const side of [ - 1, 1 ] ) {
		for ( let index = 0; index < 6; index ++ ) {

			const startY = 0.12 + index * 0.11;
			const endY = Math.min( 0.91, startY + 0.19 );
			const startU = getCenterU( startY );
			const centerShift = wrapSigned( getCenterU( endY ) - startU );
			const middleY = ( startY + endY ) * 0.5;
			mainVeins.push( {
				startY,
				endY,
				startU,
				controlX: centerShift * 0.5 + side * getHalfWidth( middleY ) * 0.3,
				endX: centerShift + side * getHalfWidth( endY ) * 0.86,
				side,
			} );

		}
	}
	const fineVeins: Vein[] = [];

	for ( const vein of mainVeins ) {

		const branchT = 0.58;
		const inverse = 1 - branchT;
		const branchY = vein.startY + ( vein.endY - vein.startY ) * branchT;
		const branchOffset = 2 * inverse * branchT * vein.controlX + branchT * branchT * vein.endX;
		const startU = fraction( vein.startU + branchOffset );
		const endY = Math.min( 0.96, branchY + 0.06 );
		// 細い脈は分かれ目から外・前へ伸ばす。中央へ戻る向きにすると隣の側脈と交差した。
		const outward = vein.side * getHalfWidth( endY ) * 0.2;
		fineVeins.push( {
			startY: branchY,
			endY,
			startU,
			controlX: outward * 0.45,
			endX: outward,
			side: vein.side,
		} );

	}

	for ( let y = 4; y < CROP_LEAF_TEXTURE_SIZE - 4; y ++ ) {

		const v = y / ( CROP_LEAF_TEXTURE_SIZE - 1 );
		const progress = clamp( ( v - 0.045 ) / 0.91, 0, 1 );
		const halfWidth = getHalfWidth( progress );
		if ( halfWidth <= 0 ) continue;

		for ( let x = 4; x < CROP_LEAF_TEXTURE_SIZE - 4; x ++ ) {

			const u = x / ( CROP_LEAF_TEXTURE_SIZE - 1 );
			const center = getCenterU( progress );
			const across = ( u - center ) / halfWidth;
			if ( Math.abs( across ) >= 1 ) continue;

			const edge = Math.abs( across );
			const baseLight = 0.62 + 0.12 * ( 1 - smoothstep( 0.12, 0.78, progress ) );
			const centerGlow = 0.08 * ( 1 - smoothstep( 0, 0.48, edge ) );
			// 縁は濃い輪郭線にせず、中心から縁へゆるやかに暗くする。
			const marginShade = 0.12 * smoothstep( 0.35, 1, edge );
			const midribDistance = Math.abs( across ) * halfWidth;
			const midrib = 1 - smoothstep( 0.006, 0.014, midribDistance );
			const midribShadow = smoothstep( 0.014, 0.021, midribDistance ) * ( 1 - smoothstep( 0.024, 0.038, midribDistance ) );
			let sideVein = 0;
			let sideShadow = 0;

			for ( const vein of mainVeins ) {

				const localU = wrapSigned( u - vein.startU );
				const distance = distanceToCurvedVein( localU, progress, vein.startY, vein.endY, vein.controlX, vein.endX );
				const tipFade = curvedVeinTipFade( progress, vein.startY, vein.endY );
				sideVein = Math.max( sideVein, ( 1 - smoothstep( 0.0025, 0.0065, distance ) ) * tipFade );
				sideShadow = Math.max( sideShadow, smoothstep( 0.006, 0.011, distance ) * ( 1 - smoothstep( 0.014, 0.025, distance ) ) * tipFade );

			}

			let fineVein = 0;
			let fineShadow = 0;

			for ( const vein of fineVeins ) {

				const localU = wrapSigned( u - vein.startU );
				const distance = distanceToCurvedVein( localU, progress, vein.startY, vein.endY, vein.controlX, vein.endX );
				const tipFade = curvedVeinTipFade( progress, vein.startY, vein.endY );
				fineVein = Math.max( fineVein, ( 1 - smoothstep( 0.0018, 0.0045, distance ) ) * tipFade );
				fineShadow = Math.max( fineShadow, smoothstep( 0.004, 0.007, distance ) * ( 1 - smoothstep( 0.01, 0.017, distance ) ) * tipFade );

			}

			// 白い主脈と段階の違う枝脈に、その両脇の暗い筋を重ねる。
			const value = baseLight + centerGlow - marginShade + midrib * 0.25 + sideVein * 0.19 + fineVein * 0.1 - midribShadow * 0.13 - sideShadow * 0.1 - fineShadow * 0.06;
			paintGray( data, x, y, value );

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
