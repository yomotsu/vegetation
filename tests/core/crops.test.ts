import { describe, expect, it } from 'vitest';
import { generateCabbageData } from '../../src/core/crops/cabbage';
import { generateCarrotData, normalizeCarrotGenerationOptions } from '../../src/core/crops/carrot';
import { addBentLeaf, fitCropMeshes } from '../../src/core/crops/crop';
import { generatePumpkinData } from '../../src/core/crops/pumpkin';
import { MeshBuilder } from '../../src/core/meshBuilder';
import { prepareVegetationAsset } from '../../src/core/vegetationAssetPreparation';
import type { MeshData, VegetationData } from '../../src/core/types';
import { validateMeshData } from '../helpers/validateMeshData';

interface CropTestOptions {
	seed?: number;
	height?: number;
	leafColor?: number;
}

interface CropTestRow {
	name: string;
	generate: ( options?: CropTestOptions ) => VegetationData;
	kind: string;
	height: number;
	parts: string[];
	colors: Record<string, number>;
	maxVertices: [ number, number, number ];
}

const crops: CropTestRow[] = [
	{
		name: 'cabbage',
		generate: ( options ) => generateCabbageData( options ),
		kind: 'cabbage',
		height: 0.3,
		parts: [ 'leaf', 'head' ],
		colors: { leaf: 0x86b8a0, head: 0xd6eb9c },
		maxVertices: [ 460, 230, 115 ],
	},
	{
		name: 'pumpkin',
		generate: ( options ) => generatePumpkinData( options ),
		kind: 'pumpkin',
		height: 0.45,
		parts: [ 'fruit', 'stalk', 'vine', 'leaf' ],
		colors: { fruit: 0xf08a24, stalk: 0xb0a040, vine: 0xa8c23a, leaf: 0xa8c23a },
		maxVertices: [ 500, 250, 120 ],
	},
	{
		name: 'carrot',
		generate: ( options ) => generateCarrotData( options ),
		kind: 'carrot',
		height: 0.4,
		parts: [ 'root', 'stem', 'leaf' ],
		colors: { root: 0xf07a1e, stem: 0x6cb83a, leaf: 0x6cb83a },
		maxVertices: [ 350, 180, 90 ],
	},
];

function sameBytes( a: ArrayLike<number>, b: ArrayLike<number> ): boolean {

	if ( a.length !== b.length ) return false;
	for ( let index = 0; index < a.length; index ++ ) if ( a[ index ] !== b[ index ] ) return false;
	return true;

}

function srgbByteToLinear( value: number ): number {

	const normalized = value / 255;
	return normalized <= 0.04045 ? normalized / 12.92 : ( ( normalized + 0.055 ) / 1.055 ) ** 2.4;

}

function estimateCarrotSoilCoverage( blackRoot: Uint8Array, whiteRoot: Uint8Array, offset: number ): number {

	let difference = 0;
	for ( let channel = 0; channel < 3; channel ++ ) {
		difference += Math.abs( srgbByteToLinear( whiteRoot[ offset + channel ]! ) - srgbByteToLinear( blackRoot[ offset + channel ]! ) );
	}

	// 根色の明度成分は約 0.7〜0.85。中間値を基準に被覆率を近似する。
	return Math.max( 0, Math.min( 1, 1 - difference / ( 3 * 0.76 ) ) );

}

function pixelBrightness( data: Uint8Array, offset: number ): number {

	return data[ offset ]! * 0.2126 + data[ offset + 1 ]! * 0.7152 + data[ offset + 2 ]! * 0.0722;

}

function getMaximumY( mesh: MeshData ): number {

	let maximum = - Infinity;
	for ( let index = 1; index < mesh.positions.length; index += 3 ) maximum = Math.max( maximum, mesh.positions[ index ]! );
	return maximum;

}

function getPartVertices( mesh: MeshData, partIndex: number ): number[] {

	const vertices = new Set<number>();

	for ( const group of mesh.groups ) {
		if ( group.partIndex !== partIndex ) continue;
		for ( let index = group.start; index < group.start + group.count; index ++ ) vertices.add( mesh.indices[ index ]! );
	}

	return [ ...vertices ];

}

function hashPartVertexPositions( mesh: MeshData, partIndex: number ): number {

	let hash = 2166136261;
	const vertices = getPartVertices( mesh, partIndex ).sort( ( a, b ) => a - b );

	for ( const vertex of vertices ) {
		for ( let axis = 0; axis < 3; axis ++ ) {

			const value = Math.round( mesh.positions[ vertex * 3 + axis ]! * 1e7 );
			hash = Math.imul( hash ^ value, 16777619 );

		}
	}

	return hash >>> 0;

}

function hashTypedArray( values: Float32Array | Uint32Array ): number {

	let hash = 2166136261;
	const bytes = new Uint8Array( values.buffer, values.byteOffset, values.byteLength );

	for ( const byte of bytes ) hash = Math.imul( hash ^ byte, 16777619 );

	return hash >>> 0;

}

function getPartComponents( mesh: MeshData, partIndex: number ): number[][] {

	const adjacency = new Map<number, Set<number>>();
	const connect = ( a: number, b: number ) => {
		if ( ! adjacency.has( a ) ) adjacency.set( a, new Set() );
		if ( ! adjacency.has( b ) ) adjacency.set( b, new Set() );
		adjacency.get( a )!.add( b );
		adjacency.get( b )!.add( a );
	};

	for ( const group of mesh.groups ) {
		if ( group.partIndex !== partIndex ) continue;

		for ( let index = group.start; index < group.start + group.count; index += 3 ) {
			const a = mesh.indices[ index ]!;
			const b = mesh.indices[ index + 1 ]!;
			const c = mesh.indices[ index + 2 ]!;
			connect( a, b );
			connect( b, c );
			connect( c, a );
		}
	}

	const visited = new Set<number>();
	const components: number[][] = [];

	for ( const start of adjacency.keys() ) {
		if ( visited.has( start ) ) continue;

		const component: number[] = [];
		const pending = [ start ];
		visited.add( start );

		while ( pending.length > 0 ) {
			const vertex = pending.pop()!;
			component.push( vertex );
			for ( const neighbor of adjacency.get( vertex )! ) {
				if ( visited.has( neighbor ) ) continue;
				visited.add( neighbor );
				pending.push( neighbor );
			}
		}

		components.push( component );
	}

	return components;

}

function getComponentBounds( mesh: MeshData, vertices: number[] ): [ number, number, number, number, number, number ] {

	const bounds: [ number, number, number, number, number, number ] = [ Infinity, - Infinity, Infinity, - Infinity, Infinity, - Infinity ];

	for ( const vertex of vertices ) {
		for ( let axis = 0; axis < 3; axis ++ ) {

			const value = mesh.positions[ vertex * 3 + axis ]!;
			bounds[ axis * 2 ] = Math.min( bounds[ axis * 2 ]!, value );
			bounds[ axis * 2 + 1 ] = Math.max( bounds[ axis * 2 + 1 ]!, value );

		}
	}

	return bounds;

}

function getPumpkinLeafSizes( mesh: MeshData ): { length: number; width: number }[] {

	return getPartComponents( mesh, 3 ).map( ( component ) => {

		const vertices = component.sort( ( a, b ) => a - b );
		const rowCenter = ( row: number ): [ number, number, number ] => {
			const first = vertices[ row * 2 ]!;
			const second = vertices[ row * 2 + 1 ]!;
			return [ 0, 1, 2 ].map( ( axis ) => ( mesh.positions[ first * 3 + axis ]! + mesh.positions[ second * 3 + axis ]! ) * 0.5 ) as [ number, number, number ];
		};
		const first = rowCenter( 0 );
		const last = rowCenter( 3 );
		let width = 0;

		for ( let row = 0; row < 4; row ++ ) {
			const left = vertices[ row * 2 ]!;
			const right = vertices[ row * 2 + 1 ]!;
			width = Math.max( width, Math.hypot(
				mesh.positions[ left * 3 ]! - mesh.positions[ right * 3 ]!,
				mesh.positions[ left * 3 + 1 ]! - mesh.positions[ right * 3 + 1 ]!,
				mesh.positions[ left * 3 + 2 ]! - mesh.positions[ right * 3 + 2 ]!,
			) );
		}

		return {
			length: Math.hypot( last[ 0 ] - first[ 0 ], last[ 1 ] - first[ 1 ], last[ 2 ] - first[ 2 ] ),
			width,
		};

	} );

}

function getPumpkinVineTubeDiameter( mesh: MeshData ): number {

	const mainVine = getPartComponents( mesh, 2 ).sort( ( a, b ) => b.length - a.length )[ 0 ]!.sort( ( a, b ) => a - b );
	let maximumDiameter = 0;

	for ( let ring = 0; ring < 32; ring ++ ) {
		for ( let first = 0; first < 4; first ++ ) {
			for ( let second = first + 1; second < 4; second ++ ) {

				const a = mainVine[ ring * 4 + first ]!;
				const b = mainVine[ ring * 4 + second ]!;
				maximumDiameter = Math.max( maximumDiameter, Math.hypot(
					mesh.positions[ a * 3 ]! - mesh.positions[ b * 3 ]!,
					mesh.positions[ a * 3 + 1 ]! - mesh.positions[ b * 3 + 1 ]!,
					mesh.positions[ a * 3 + 2 ]! - mesh.positions[ b * 3 + 2 ]!,
				) );

			}
		}
	}

	return maximumDiameter;

}

function getPumpkinPetioleTubeDiameter( mesh: MeshData ): number {

	const petioles = getPartComponents( mesh, 2 ).filter( ( component ) => component.length === 12 );
	let maximumDiameter = 0;

	for ( const component of petioles ) {
		const vertices = component.sort( ( a, b ) => a - b );
		for ( let ring = 0; ring < 3; ring ++ ) {
			for ( let first = 0; first < 4; first ++ ) {
				for ( let second = first + 1; second < 4; second ++ ) {

					const a = vertices[ ring * 4 + first ]!;
					const b = vertices[ ring * 4 + second ]!;
					maximumDiameter = Math.max( maximumDiameter, Math.hypot(
						mesh.positions[ a * 3 ]! - mesh.positions[ b * 3 ]!,
						mesh.positions[ a * 3 + 1 ]! - mesh.positions[ b * 3 + 1 ]!,
						mesh.positions[ a * 3 + 2 ]! - mesh.positions[ b * 3 + 2 ]!,
					) );

				}
			}
		}
	}

	return maximumDiameter;

}

function getXZRadius( mesh: MeshData, vertices?: number[] ): number {

	let maximumSquared = 0;
	const selected = vertices ?? Array.from( { length: mesh.positions.length / 3 }, ( _value, index ) => index );

	for ( const vertex of selected ) {
		const x = mesh.positions[ vertex * 3 ]!;
		const z = mesh.positions[ vertex * 3 + 2 ]!;
		maximumSquared = Math.max( maximumSquared, x * x + z * z );
	}

	return Math.sqrt( maximumSquared );

}

describe( 'crop common mesh helpers', () => {

	it( 'builds the expected bent leaf grid and indices', () => {

		const builder = new MeshBuilder();
		addBentLeaf( builder, {
			base: [ 0.2, 0.3, - 0.1 ],
			direction: [ 1, 0, 0 ],
			side: [ 0, 0, - 1 ],
			length: 0.4,
			width: 0.2,
			curl: 0,
			cup: 0,
			columns: 2,
			rows: 3,
			uvRect: [ 0.1, 0.2, 0.8, 0.9 ],
			color: [ 0.7, 0.8, 0.6 ],
			normalBend: 0.25,
		}, 0 );
		const mesh = builder.build();

		expect( mesh.positions.length / 3 ).toBe( ( 2 + 1 ) * ( 3 + 1 ) );
		expect( mesh.indices.length / 3 ).toBe( 2 * 3 * 2 );

	} );

	it( 'keeps a flat leaf on its plane, centered at the root and the expected length', () => {

		const builder = new MeshBuilder();
		const base: [ number, number, number ] = [ 0.2, 0.3, - 0.1 ];
		const direction: [ number, number, number ] = [ 1, 0, 0 ];
		const side: [ number, number, number ] = [ 0, 0, - 1 ];
		addBentLeaf( builder, {
			base,
			direction,
			side,
			length: 0.4,
			width: 0.2,
			curl: 0,
			cup: 0,
			columns: 2,
			rows: 3,
			uvRect: [ 0, 0, 1, 1 ],
			color: [ 1, 1, 1 ],
			normalBend: 0,
		}, 0 );
		const mesh = builder.build();
		const planeNormal: [ number, number, number ] = [ 0, 1, 0 ];

		for ( let vertex = 0; vertex < mesh.positions.length / 3; vertex ++ ) {

			const offset = vertex * 3;
			const relative = [ mesh.positions[ offset ]! - base[ 0 ], mesh.positions[ offset + 1 ]! - base[ 1 ], mesh.positions[ offset + 2 ]! - base[ 2 ] ];
		const distanceToPlane = relative[ 0 ]! * planeNormal[ 0 ] + relative[ 1 ]! * planeNormal[ 1 ] + relative[ 2 ]! * planeNormal[ 2 ]!;
			const normalLength = Math.hypot( mesh.normals[ offset ]!, mesh.normals[ offset + 1 ]!, mesh.normals[ offset + 2 ]! );
			expect( Math.abs( distanceToPlane ) ).toBeLessThan( 1e-6 );
			expect( normalLength ).toBeCloseTo( 1, 6 );

		}

		const point = ( row: number, column: number ) => {
			const vertex = row * 3 + column;
			return [ mesh.positions[ vertex * 3 ]!, mesh.positions[ vertex * 3 + 1 ]!, mesh.positions[ vertex * 3 + 2 ]! ];
		};
		const midpoint = ( row: number ) => {
			const left = point( row, 0 );
			const right = point( row, 2 );
			return [ ( left[ 0 ]! + right[ 0 ]! ) * 0.5, ( left[ 1 ]! + right[ 1 ]! ) * 0.5, ( left[ 2 ]! + right[ 2 ]! ) * 0.5 ];
		};
		const baseMidpoint = midpoint( 0 );
		const tipMidpoint = midpoint( 3 );
		expect( baseMidpoint[ 0 ] ).toBeCloseTo( base[ 0 ], 6 );
		expect( baseMidpoint[ 1 ] ).toBeCloseTo( base[ 1 ], 6 );
		expect( baseMidpoint[ 2 ] ).toBeCloseTo( base[ 2 ], 6 );
		expect( Math.hypot( tipMidpoint[ 0 ]! - base[ 0 ], tipMidpoint[ 1 ]! - base[ 1 ], tipMidpoint[ 2 ]! - base[ 2 ] ) ).toBeCloseTo( 0.4, 6 );

		expect( mesh.windWeight[ 0 ] ).toBe( 0 );
		expect( mesh.windWeight[ 9 ] ).toBe( 1 );

	} );

	it( 'fits all crop meshes to the requested LOD0 top height', () => {

		const builder = new MeshBuilder();
		builder.beginGroup( 0 );
		builder.addVertex( [ 0, 0, 0 ], [ 0, 1, 0 ], [ 0, 0 ], [ 1, 1, 1 ], 0 );
		builder.addVertex( [ 0, 0.25, 0 ], [ 0, 1, 0 ], [ 0, 0 ], [ 1, 1, 1 ], 0 );
		builder.addVertex( [ 0, 0.75, 0 ], [ 0, 1, 0 ], [ 0, 0 ], [ 1, 1, 1 ], 0 );
		const first = builder.build();
		const second = builder.build();

		fitCropMeshes( [ first, first, second ], 0.6 );

		expect( getMaximumY( first ) ).toBeCloseTo( 0.6, 6 );
		expect( getMaximumY( second ) ).toBeCloseTo( 0.6, 6 );

	} );

} );

describe( 'LOD0 crops', () => {

	it( 'keeps the default pumpkin mesh byte-identical', () => {

		const hashes = [ 1, 13, 31 ].map( ( seed ) => {

			const mesh = generatePumpkinData( { seed } ).lods[ 0 ]!;
			return {
				seed,
				positions: hashTypedArray( mesh.positions ),
				normals: hashTypedArray( mesh.normals ),
				uvs: hashTypedArray( mesh.uvs ),
				indices: hashTypedArray( mesh.indices ),
			};

		} );

		expect( hashes ).toEqual( [
			{ seed: 1, positions: 2380092410, normals: 1026484846, uvs: 1672172358, indices: 158058546 },
			{ seed: 13, positions: 2231646809, normals: 1607491131, uvs: 1672172358, indices: 158058546 },
			{ seed: 31, positions: 726302558, normals: 3886205727, uvs: 1672172358, indices: 158058546 },
		] );

	} );

	it.each( crops )( 'generates valid $name data with the stage-one layout', ( crop ) => {

		const data = crop.generate( { seed: 17 } );
		const lod0 = data.lods[ 0 ]!;
		const leafPart = data.parts.find( ( part ) => part.name === 'leaf' )!;
		const texture = data.textures.leaf!;
		const alphaValues = new Set<number>();

		expect( data.kind ).toBe( crop.kind );
		expect( data.parts.map( ( part ) => part.name ) ).toEqual( crop.parts );
		for ( const [ name, color ] of Object.entries( crop.colors ) ) expect( data.parts.find( ( part ) => part.name === name )!.defaultColor ).toBe( color );
		expect( data.collider ).toBeNull();
		expect( data.lods ).toHaveLength( 5 );
		if ( crop.name === 'pumpkin' ) expect( data.bounds.height ).toBeCloseTo( crop.height, 6 );
		else expect( data.bounds.height ).toBe( crop.height );
		expect( lod0.positions.length / 3 ).toBeLessThanOrEqual( crop.maxVertices[ 0 ] );
		expect( data.lods.every( ( lod ) => lod.positions.length === lod0.positions.length ) ).toBe( true );
		expect( data.lods.every( ( lod ) => lod === lod0 ) ).toBe( true );
		validateMeshData( lod0 );
		expect( getMaximumY( lod0 ) ).toBeLessThan( crop.height * 1.02 );
		expect( leafPart.alphaTest ).toBeGreaterThan( 0 );
		expect( leafPart.upNormalCards ).toBe( true );
		expect( leafPart.doubleSided ).toBe( false );
		expect( leafPart.texture ).toBe( 'leaf' );
		expect( texture.width > 0 && ( texture.width & ( texture.width - 1 ) ) === 0 ).toBe( true );
		expect( texture.height > 0 && ( texture.height & ( texture.height - 1 ) ) === 0 ).toBe( true );

		for ( let offset = 3; offset < texture.data.length; offset += 4 ) alphaValues.add( texture.data[ offset ]! );
		expect( alphaValues.has( 0 ) ).toBe( true );
		expect( alphaValues.has( 255 ) ).toBe( true );

	} );

	it.each( crops )( 'keeps $name repeatable for a seed and changes geometry for another seed', ( crop ) => {

		const first = crop.generate( { seed: 23 } );
		const repeated = crop.generate( { seed: 23 } );
		const changed = crop.generate( { seed: 24 } );

		expect( sameBytes( first.lods[ 0 ]!.positions, repeated.lods[ 0 ]!.positions ) ).toBe( true );
		expect( sameBytes( first.textures.leaf!.data, repeated.textures.leaf!.data ) ).toBe( true );
		expect( sameBytes( first.lods[ 0 ]!.positions, changed.lods[ 0 ]!.positions ) ).toBe( false );

	} );

	it.each( crops )( 'keeps the $name leaf texture unchanged when leaf color changes', ( crop ) => {

		const original = crop.generate( { seed: 31 } );
		const recolored = crop.generate( { seed: 31, leafColor: 0xff0000 } );

		expect( sameBytes( original.textures.leaf!.data, recolored.textures.leaf!.data ) ).toBe( true );

	} );

	it( 'keeps the cabbage head texture power-of-two and independent of colors', () => {

		const original = generateCabbageData( { seed: 31 } );
		const recolored = generateCabbageData( { seed: 31, leafColor: 0xff0000, headColor: 0x0000ff } );
		const texture = original.textures.head!;

		expect( texture.width > 0 && ( texture.width & ( texture.width - 1 ) ) === 0 ).toBe( true );
		expect( texture.height > 0 && ( texture.height & ( texture.height - 1 ) ) === 0 ).toBe( true );
		expect( sameBytes( texture.data, recolored.textures.head!.data ) ).toBe( true );
		let opaque = true;

		for ( let offset = 3; offset < texture.data.length; offset += 4 ) {
			if ( texture.data[ offset ] !== 255 ) opaque = false;
		}

		expect( opaque ).toBe( true );
		expect( original.parts.find( ( part ) => part.name === 'head' )!.texture ).toBe( 'head' );

	} );

	it( 'creates a seamless opaque carrot root texture with independent soil color', () => {

		const data = generateCarrotData( { seed: 1 } );
		const texture = data.textures.root!;
		const normal = data.textures.rootNormal!;
		let opaque = true;
		let seamMatches = true;
		let normalSeamMatches = true;
		let normalVaries = false;
		let coloredPixels = false;

		for ( let y = 0; y < texture.height; y ++ ) {

			const first = ( y * texture.width ) * 4;
			const last = ( y * texture.width + texture.width - 1 ) * 4;
			for ( let channel = 0; channel < 4; channel ++ ) {
				if ( texture.data[ first + channel ] !== texture.data[ last + channel ] ) seamMatches = false;
				if ( normal.data[ first + channel ] !== normal.data[ last + channel ] ) normalSeamMatches = false;
			}

			for ( let x = 0; x < texture.width; x ++ ) {

				const offset = ( y * texture.width + x ) * 4;
				const red = texture.data[ offset ]!;
				const green = texture.data[ offset + 1 ]!;
				const blue = texture.data[ offset + 2 ]!;
				if ( red !== green || green !== blue ) coloredPixels = true;
				if ( texture.data[ offset + 3 ] !== 255 ) opaque = false;
				if ( normal.data[ offset + 3 ] !== 255 ) opaque = false;
				if ( normal.data[ offset ] !== 128 || normal.data[ offset + 1 ] !== 128 || normal.data[ offset + 2 ] !== 255 ) normalVaries = true;

			}

		}

		expect( texture.width ).toBe( 256 );
		expect( texture.height ).toBe( 256 );
		expect( texture.wrapS ).toBe( 'repeat' );
		expect( texture.wrapT ).toBe( 'clamp' );
		expect( normal.wrapS ).toBe( 'repeat' );
		expect( normal.wrapT ).toBe( 'clamp' );
		expect( seamMatches ).toBe( true );
		expect( normalSeamMatches ).toBe( true );
		expect( normalVaries ).toBe( true );
		expect( coloredPixels ).toBe( true );
		expect( opaque ).toBe( true );
		expect( data.parts.find( ( part ) => part.name === 'root' )!.texture ).toBe( 'root' );
		expect( data.parts.find( ( part ) => part.name === 'root' )!.normalTexture ).toBe( 'rootNormal' );
		expect( data.parts.find( ( part ) => part.name === 'root' )!.colorizesTexture ).toBe( true );
		expect( data.textureGenerators?.root?.type ).toBe( 'carrot-root' );
		expect( data.lods[ 0 ]!.positions.length / 3 ).toBe( 348 );
		expect( data.lods[ 0 ]!.positions.length / 3 ).toBeLessThanOrEqual( 350 );

	} );

	it( 'uses different repeating UVs per carrot root and preserves the leaf positions', () => {

		const mesh = generateCarrotData( { seed: 1 } ).lods[ 0 ]!;
		const roots = getPartComponents( mesh, 0 )
			.map( ( component ) => component.sort( ( a, b ) => a - b ) )
			.sort( ( a, b ) => a[ 0 ]! - b[ 0 ]! );
		const layouts = roots.map( ( root, index ) => {

			// 各根は先頭6頂点が肩のリング。末尾は同じ位置を複製した継ぎ目。
			const ringU = root.slice( 0, 6 ).map( ( vertex ) => mesh.uvs[ vertex * 2 ]! );
			const offset = ringU[ 0 ]!;
			const expectedOffset = index / roots.length;
			const offsetJitter = ( offset - expectedOffset + 1.5 ) % 1 - 0.5;

			return {
				offset,
				direction: Math.sign( ringU[ 1 ]! - ringU[ 0 ]! ),
				span: Math.abs( ringU[ 5 ]! - ringU[ 0 ]! ),
				offsetJitter,
			};

		} );

		expect( roots ).toHaveLength( 3 );
		expect( layouts.map( ( layout ) => layout.direction ) ).toEqual( [ 1, - 1, 1 ] );

		for ( const layout of layouts ) {
			expect( layout.offset ).toBeGreaterThanOrEqual( 0 );
			expect( layout.offset ).toBeLessThan( 1 );
			expect( layout.span ).toBeCloseTo( 1, 6 );
			expect( Math.abs( layout.offsetJitter ) ).toBeLessThanOrEqual( 0.060001 );
		}

		// 根を沈める前に記録した seed 1 の葉頂点位置ハッシュ。
		expect( getPartVertices( mesh, 1 ) ).toHaveLength( 120 );
		expect( getPartVertices( mesh, 2 ) ).toHaveLength( 96 );
		expect( hashPartVertexPositions( mesh, 2 ) ).toBe( 302716007 );
		expect( mesh.positions.length / 3 ).toBe( 348 );

	} );

	it( 'keeps carrot soil pixels fixed when root color changes and forwards the color through normalization', () => {

		const sourceData = generateCarrotData( { seed: 1 } );
		const original = sourceData.textures.root!;
		const rootColor = 0x48a9d8;
		const normalized = normalizeCarrotGenerationOptions( { seed: 1 }, { root: rootColor } );
		const generatedWithColorData = generateCarrotData( normalized.options );
		const generatedWithColor = generatedWithColorData.textures.root!;
		const defaultPrepared = prepareVegetationAsset( sourceData );
		const preparedWithColor = prepareVegetationAsset( sourceData, normalized.colors );
		const recolored = preparedWithColor.data.textures.root!;
		const blackRoot = generateCarrotData( { seed: 1, rootColor: 0x000000 } ).textures.root!;
		const whiteRoot = generateCarrotData( { seed: 1, rootColor: 0xffffff } ).textures.root!;
		let fullyCoveredPixels = 0;
		let unchangedSoilPixels = 0;
		let groundFilmPixels = 0;
		let groundCorePixels = 0;
		let groundPixels = 0;
		let allFilmPixels = 0;
		let allCorePixels = 0;
		let allPixels = 0;
		let roughnessTotal = 0;
		let roughnessPairs = 0;

		expect( normalized.options.rootColor ).toBe( rootColor );
		expect( generatedWithColor.wrapS ).toBe( 'repeat' );
		expect( generatedWithColor.wrapT ).toBe( 'clamp' );
		expect( generatedWithColorData.textures.rootNormal!.wrapS ).toBe( 'repeat' );
		expect( generatedWithColorData.textures.rootNormal!.wrapT ).toBe( 'clamp' );
		expect( recolored.wrapS ).toBe( 'repeat' );
		expect( recolored.wrapT ).toBe( 'clamp' );
		expect( sameBytes( generatedWithColor.data, recolored.data ) ).toBe( true );
		expect( sameBytes( sourceData.textures.rootNormal!.data, generatedWithColorData.textures.rootNormal!.data ) ).toBe( true );
		expect( sameBytes( defaultPrepared.data.textures.rootNormal!.data, preparedWithColor.data.textures.rootNormal!.data ) ).toBe( true );

		for ( let y = 0; y < original.height; y ++ ) {
			for ( let x = 0; x < original.width; x ++ ) {

				const offset = ( y * original.width + x ) * 4;
				const coverage = estimateCarrotSoilCoverage( blackRoot.data, whiteRoot.data, offset );
				const ground = y / ( original.height - 1 ) < 0.42;
				allPixels ++;
				if ( coverage > 0.1 ) allFilmPixels ++;
				if ( coverage > 0.6 ) allCorePixels ++;
				if ( ground ) {
					groundPixels ++;
					if ( coverage > 0.1 ) groundFilmPixels ++;
					if ( coverage > 0.6 ) groundCorePixels ++;
				}

				// 被覆がほぼ 1 の粒は rootColor を変えても元の土色を保つ。
				if ( coverage > 0.9999 ) {
					fullyCoveredPixels ++;
					if ( original.data[ offset ] === recolored.data[ offset ] && original.data[ offset + 1 ] === recolored.data[ offset + 1 ] && original.data[ offset + 2 ] === recolored.data[ offset + 2 ] ) unchangedSoilPixels ++;
				}

				if ( x + 1 < original.width && coverage > 0.85 ) {
					const rightOffset = offset + 4;
					const neighborCoverage = estimateCarrotSoilCoverage( blackRoot.data, whiteRoot.data, rightOffset );
					if ( neighborCoverage > 0.85 ) {
						roughnessTotal += Math.abs( pixelBrightness( original.data, offset ) - pixelBrightness( original.data, rightOffset ) );
						roughnessPairs ++;
					}
				}

			}
		}

		expect( groundFilmPixels / groundPixels ).toBeGreaterThanOrEqual( 0.3 );
		expect( groundFilmPixels / groundPixels ).toBeLessThanOrEqual( 0.45 );
		expect( groundCorePixels / groundPixels ).toBeGreaterThanOrEqual( 0.1 );
		expect( groundCorePixels / groundPixels ).toBeLessThanOrEqual( 0.2 );
		expect( allFilmPixels / allPixels ).toBeGreaterThan( groundFilmPixels / groundPixels );
		expect( allCorePixels / allPixels ).toBeGreaterThan( groundCorePixels / groundPixels );
		expect( fullyCoveredPixels ).toBeGreaterThan( 1000 );
		expect( unchangedSoilPixels / fullyCoveredPixels ).toBeGreaterThan( 0.99 );
		expect( roughnessPairs ).toBeGreaterThan( 1000 );
		expect( roughnessTotal / roughnessPairs ).toBeGreaterThan( 5 );

	} );

	it( 'keeps a transparent one pixel border around cabbage leaf texture', () => {

		const texture = generateCabbageData( { seed: 31 } ).textures.leaf!;
		let transparent = true;

		for ( let x = 0; x < texture.width; x ++ ) {
			if ( texture.data[ ( x ) * 4 + 3 ] !== 0 ) transparent = false;
			if ( texture.data[ ( ( texture.height - 1 ) * texture.width + x ) * 4 + 3 ] !== 0 ) transparent = false;
		}

		for ( let y = 0; y < texture.height; y ++ ) {
			if ( texture.data[ ( y * texture.width ) * 4 + 3 ] !== 0 ) transparent = false;
			if ( texture.data[ ( y * texture.width + texture.width - 1 ) * 4 + 3 ] !== 0 ) transparent = false;
		}

		expect( transparent ).toBe( true );

	} );

	it( 'keeps a transparent one pixel border and clear margins around pumpkin leaf texture', () => {

		const texture = generatePumpkinData( { seed: 31 } ).textures.leaf!;
		let minimumX = texture.width;
		let minimumY = texture.height;
		let maximumX = - 1;
		let maximumY = - 1;

		for ( let y = 0; y < texture.height; y ++ ) {
			for ( let x = 0; x < texture.width; x ++ ) {

				const alpha = texture.data[ ( y * texture.width + x ) * 4 + 3 ]!;
				if ( alpha === 0 ) continue;
				minimumX = Math.min( minimumX, x );
				minimumY = Math.min( minimumY, y );
				maximumX = Math.max( maximumX, x );
				maximumY = Math.max( maximumY, y );

			}
		}

		expect( minimumX / texture.width ).toBeGreaterThanOrEqual( 0.04 );
		expect( minimumX / texture.width ).toBeLessThanOrEqual( 0.06 );
		expect( minimumY / texture.height ).toBeGreaterThanOrEqual( 0.04 );
		expect( minimumY / texture.height ).toBeLessThanOrEqual( 0.06 );
		expect( ( texture.width - 1 - maximumX ) / texture.width ).toBeGreaterThanOrEqual( 0.04 );
		expect( ( texture.width - 1 - maximumX ) / texture.width ).toBeLessThanOrEqual( 0.06 );
		expect( ( texture.height - 1 - maximumY ) / texture.height ).toBeGreaterThanOrEqual( 0.04 );
		expect( ( texture.height - 1 - maximumY ) / texture.height ).toBeLessThanOrEqual( 0.06 );

	} );

	it( 'keeps the pale cabbage head color when only the leaf color changes', () => {

		// 実物のキャベツは外葉が青緑、結球が淡い黄緑（2026-11-18 ユーザー提供の写真）。
		const data = generateCabbageData( { leafColor: 0x385c27 } );
		const head = data.parts.find( ( part ) => part.name === 'head' )!;

		expect( head.defaultColor ).toBe( 0xd6eb9c );

	} );

	it.each( crops )( 'fits $name proportions at small and large heights', ( crop ) => {

		const small = crop.generate( { seed: 7, height: 0.15 } );
		const large = crop.generate( { seed: 7, height: 0.8 } );

		for ( const data of [ small, large ] ) {
			validateMeshData( data.lods[ 0 ]! );
			expect( getMaximumY( data.lods[ 0 ]! ) ).toBeLessThan( data.bounds.height * 1.02 );
		}

		if ( crop.name !== 'pumpkin' ) expect( getXZRadius( small.lods[ 0 ]! ) / small.bounds.height ).toBeCloseTo( getXZRadius( large.lods[ 0 ]! ) / large.bounds.height, 5 );

	} );

	it.each( crops )( 'rejects invalid $name heights', ( crop ) => {

		for ( const height of [ 0, - 1, Number.NaN, Number.POSITIVE_INFINITY ] ) {
			expect( () => crop.generate( { height } ) ).toThrow( RangeError );
		}

	} );

	it.each( crops )( 'keeps $name under its LOD0 vertex budget for seeds 1 through 20', ( crop ) => {

		for ( let seed = 1; seed <= 20; seed ++ ) {
			const vertexCount = crop.generate( { seed } ).lods[ 0 ]!.positions.length / 3;
			expect( vertexCount ).toBeLessThanOrEqual( crop.maxVertices[ 0 ] );
		}

	} );

	it( 'keeps the cabbage head close to the center of its rosette', () => {

		const mesh = generateCabbageData( { seed: 9 } ).lods[ 0 ]!;
		const headVertices = getPartVertices( mesh, 1 );

		expect( getXZRadius( mesh, headVertices ) ).toBeLessThanOrEqual( getXZRadius( mesh ) * 0.5 );

	} );

	it( 'sets the cabbage head into the soil and brings the outer leaf edges to ground level', () => {

		const data = generateCabbageData( { seed: 9 } );
		const mesh = data.lods[ 0 ]!;
		const headVertices = getPartVertices( mesh, 1 );
		const leafVertices = getPartVertices( mesh, 0 );
		const headMinimumY = Math.min( ...headVertices.map( ( vertex ) => mesh.positions[ vertex * 3 + 1 ]! ) );
		const leafRadius = getXZRadius( mesh, leafVertices );
		const outerEdge = leafVertices.filter( ( vertex ) => {
			const x = mesh.positions[ vertex * 3 ]!;
			const z = mesh.positions[ vertex * 3 + 2 ]!;
			return Math.hypot( x, z ) >= leafRadius * 0.95;
		} );
		const diameterRatio = leafRadius * 2 / data.bounds.height;

		expect( headMinimumY ).toBeLessThan( 0 );
		expect( headMinimumY ).toBeGreaterThan( - data.bounds.height * 0.08 );
		expect( outerEdge.length ).toBeGreaterThan( 0 );
		// 下の段の外葉の先が地面に着く（上の段の外葉は先を少し浮かせる）。
		expect( leafVertices.some( ( vertex ) => Math.hypot( mesh.positions[ vertex * 3 ]!, mesh.positions[ vertex * 3 + 2 ]! ) >= leafRadius * 0.8 && Math.abs( mesh.positions[ vertex * 3 + 1 ]! ) <= data.bounds.height * 0.04 ) ).toBe( true );
		expect( Math.min( ...leafVertices.map( ( vertex ) => mesh.positions[ vertex * 3 + 1 ]! ) ) ).toBeGreaterThan( - data.bounds.height * 0.08 );
		// 外葉は地面へ大きく広げる（2026-11-05 ユーザー指示で 1.3 倍）。
		expect( diameterRatio ).toBeGreaterThanOrEqual( 3.2 );
		expect( diameterRatio ).toBeLessThanOrEqual( 4.4 );

		const min = [ Infinity, Infinity, Infinity ];
		const max = [ - Infinity, - Infinity, - Infinity ];

		for ( const vertex of headVertices ) {
			for ( let axis = 0; axis < 3; axis ++ ) {
				const value = mesh.positions[ vertex * 3 + axis ]!;
				min[ axis ] = Math.min( min[ axis ]!, value );
				max[ axis ] = Math.max( max[ axis ]!, value );
			}
		}

		const center = min.map( ( value, axis ) => ( value + max[ axis ]! ) * 0.5 );
		const radius = min.map( ( value, axis ) => ( max[ axis ]! - value ) * 0.5 );
		expect( radius[ 1 ]! / Math.max( radius[ 0 ]!, radius[ 2 ]! ) ).toBeCloseTo( 0.8, 1 );
		const headIntrusions = leafVertices.filter( ( vertex ) => {
			const x = ( mesh.positions[ vertex * 3 ]! - center[ 0 ]! ) / radius[ 0 ]!;
			const y = ( mesh.positions[ vertex * 3 + 1 ]! - center[ 1 ]! ) / radius[ 1 ]!;
			const z = ( mesh.positions[ vertex * 3 + 2 ]! - center[ 2 ]! ) / radius[ 2 ]!;
			return x * x + y * y + z * z < 1 - 1e-4;
		} );

		expect( headIntrusions ).toHaveLength( 0 );

	} );

	it( 'draws two bright cabbage head midribs from base toward the top', () => {

		const texture = generateCabbageData( { seed: 31 } ).textures.head!;
		const y = Math.round( texture.height * 0.5 );
		const getGray = ( x: number ) => texture.data[ ( y * texture.width + x ) * 4 ]!;

		for ( const centerU of [ 0.25, 0.75 ] ) {

			const expectedX = Math.round( centerU * ( texture.width - 1 ) );
			let midribX = expectedX;

			for ( let x = expectedX - 10; x <= expectedX + 10; x ++ ) {
				if ( getGray( x ) > getGray( midribX ) ) midribX = x;
			}

			const neighborGray = ( getGray( midribX - 12 ) + getGray( midribX + 12 ) ) / 2;
			expect( getGray( midribX ) - neighborGray ).toBeGreaterThan( 12 );

		}

	} );

	it( 'sits the pumpkin fruit on the ground and keeps it wider than it is tall', () => {

		const data = generatePumpkinData( { seed: 13 } );
		const mesh = data.lods[ 0 ]!;
		const fruitVertices = getPartVertices( mesh, 0 );
		let minimumY = Infinity;
		let minimumX = Infinity;
		let maximumX = - Infinity;
		let minimumZ = Infinity;
		let maximumZ = - Infinity;
		let maximumY = - Infinity;

		for ( const vertex of fruitVertices ) {
			const x = mesh.positions[ vertex * 3 ]!;
			const y = mesh.positions[ vertex * 3 + 1 ]!;
			const z = mesh.positions[ vertex * 3 + 2 ]!;
			minimumY = Math.min( minimumY, y );
			maximumY = Math.max( maximumY, y );
			minimumX = Math.min( minimumX, x );
			maximumX = Math.max( maximumX, x );
			minimumZ = Math.min( minimumZ, z );
			maximumZ = Math.max( maximumZ, z );
		}

		expect( minimumY ).toBeLessThanOrEqual( 0 );
		expect( minimumY ).toBeGreaterThanOrEqual( - 0.12 * data.bounds.height );
		expect( Math.max( maximumX - minimumX, maximumZ - minimumZ ) ).toBeGreaterThan( maximumY - minimumY );

	} );

	it( 'keeps pumpkin leaves and vines fixed in size as the fruit grows', () => {

		const small = generatePumpkinData( { seed: 1, height: 0.25 } );
		const standard = generatePumpkinData( { seed: 1, height: 0.45 } );
		const large = generatePumpkinData( { seed: 1, height: 0.9 } );
		const smallMesh = small.lods[ 0 ]!;
		const standardMesh = standard.lods[ 0 ]!;
		const largeMesh = large.lods[ 0 ]!;
		const smallLeaves = getPumpkinLeafSizes( smallMesh );
		const standardLeaves = getPumpkinLeafSizes( standardMesh );
		const largeLeaves = getPumpkinLeafSizes( largeMesh );
		const smallFruit = getComponentBounds( smallMesh, getPartVertices( smallMesh, 0 ) );
		const standardFruit = getComponentBounds( standardMesh, getPartVertices( standardMesh, 0 ) );
		const largeFruit = getComponentBounds( largeMesh, getPartVertices( largeMesh, 0 ) );
		const smallFruitWidth = Math.max( smallFruit[ 1 ] - smallFruit[ 0 ], smallFruit[ 5 ] - smallFruit[ 4 ] );
		const standardFruitWidth = Math.max( standardFruit[ 1 ] - standardFruit[ 0 ], standardFruit[ 5 ] - standardFruit[ 4 ] );
		const largeFruitWidth = Math.max( largeFruit[ 1 ] - largeFruit[ 0 ], largeFruit[ 5 ] - largeFruit[ 4 ] );
		const smallVineDiameterRatio = getPumpkinVineTubeDiameter( smallMesh ) / getPumpkinVineTubeDiameter( standardMesh );
		const vineDiameterRatio = getPumpkinVineTubeDiameter( largeMesh ) / getPumpkinVineTubeDiameter( standardMesh );
		const smallPetioleDiameterRatio = getPumpkinPetioleTubeDiameter( smallMesh ) / getPumpkinPetioleTubeDiameter( standardMesh );
		const petioleDiameterRatio = getPumpkinPetioleTubeDiameter( largeMesh ) / getPumpkinPetioleTubeDiameter( standardMesh );

		expect( smallLeaves ).toHaveLength( 5 );
		expect( standardLeaves ).toHaveLength( 5 );
		expect( largeLeaves ).toHaveLength( standardLeaves.length );

		for ( let index = 0; index < standardLeaves.length; index ++ ) {

			for ( const dimension of [ 'length', 'width' ] as const ) {
				const smallRatio = smallLeaves[ index ]![ dimension ] / standardLeaves[ index ]![ dimension ];
				expect( smallRatio ).toBeGreaterThanOrEqual( 0.97 );
				expect( smallRatio ).toBeLessThanOrEqual( 1.03 );
				const ratio = largeLeaves[ index ]![ dimension ] / standardLeaves[ index ]![ dimension ];
				expect( ratio ).toBeGreaterThanOrEqual( 0.97 );
				expect( ratio ).toBeLessThanOrEqual( 1.03 );
			}

		}

		expect( smallVineDiameterRatio ).toBeGreaterThanOrEqual( 0.97 );
		expect( smallVineDiameterRatio ).toBeLessThanOrEqual( 1.03 );
		expect( vineDiameterRatio ).toBeGreaterThanOrEqual( 0.97 );
		expect( vineDiameterRatio ).toBeLessThanOrEqual( 1.03 );
		expect( smallPetioleDiameterRatio ).toBeGreaterThanOrEqual( 0.97 );
		expect( smallPetioleDiameterRatio ).toBeLessThanOrEqual( 1.03 );
		expect( petioleDiameterRatio ).toBeGreaterThanOrEqual( 0.97 );
		expect( petioleDiameterRatio ).toBeLessThanOrEqual( 1.03 );
		expect( smallFruitWidth / standardFruitWidth ).toBeCloseTo( 0.25 / 0.45, 6 );
		expect( largeFruitWidth / standardFruitWidth ).toBeCloseTo( 2, 6 );

		for ( const data of [ small, standard, large ] ) {
			expect( getMaximumY( data.lods[ 0 ]! ) ).toBe( data.bounds.height );
		}

	} );

	it( 'keeps small pumpkin leaves above ground and the vine outside the fruit', () => {

		const data = generatePumpkinData( { seed: 1, height: 0.25 } );
		const mesh = data.lods[ 0 ]!;
		const leafVertices = getPartVertices( mesh, 3 );
		const fruitVertices = getPartVertices( mesh, 0 );
		const fruitBounds = getComponentBounds( mesh, fruitVertices );
		const fruitCenterX = ( fruitBounds[ 0 ] + fruitBounds[ 1 ] ) * 0.5;
		const fruitCenterZ = ( fruitBounds[ 4 ] + fruitBounds[ 5 ] ) * 0.5;
		let fruitRadius = 0;

		for ( const vertex of fruitVertices ) {
			fruitRadius = Math.max( fruitRadius, Math.hypot( mesh.positions[ vertex * 3 ]! - fruitCenterX, mesh.positions[ vertex * 3 + 2 ]! - fruitCenterZ ) );
		}

		const fruitRadiusX = fruitRadius / 0.99;
		const mainVine = getPartComponents( mesh, 2 ).sort( ( a, b ) => b.length - a.length )[ 0 ]!.sort( ( a, b ) => a - b );
		const descentProfile: [ number, number ][] = [ [ 0.96, 0.58 ], [ 0.85, 0.86 ], [ 0.62, 0.99 ], [ 0.36, 0.97 ], [ 0.14, 0.75 ] ];
		const fit = fruitRadiusX / ( 0.25 * 0.365 );

		expect( Math.min( ...leafVertices.map( ( vertex ) => mesh.positions[ vertex * 3 + 1 ]! ) ) ).toBeGreaterThanOrEqual( 0 );
		expect( getMaximumY( mesh ) ).toBe( data.bounds.height );
		validateMeshData( mesh );

		for ( let step = 0; step < descentProfile.length; step ++ ) {

			const profileRadius = descentProfile[ step ]![ 1 ];
			const vertices = mainVine.slice( ( 11 + step ) * 4, ( 11 + step ) * 4 + 3 );
			const center = [ 0, 1, 2 ].map( ( axis ) => vertices.reduce( ( sum, vertex ) => sum + mesh.positions[ vertex * 3 + axis ]! / 3, 0 ) );
			const centerlineRadius = Math.hypot( center[ 0 ]! - fruitCenterX, center[ 2 ]! - fruitCenterZ );
			const fruitRadiusAtHeight = profileRadius * fruitRadiusX;
			const tubeRadius = 0.45 * ( 0.015 - ( 11 + step ) / 31 * 0.005 ) * fit;

			expect( centerlineRadius - fruitRadiusAtHeight ).toBeGreaterThanOrEqual( tubeRadius - 1e-4 );

		}

	} );

	it( 'keeps most carrot root geometry underground with only the shoulder above the soil for seeds 1 through 20', () => {

		for ( let seed = 1; seed <= 20; seed ++ ) {

			const data = generateCarrotData( { seed } );
			const mesh = data.lods[ 0 ]!;
			const roots = getPartComponents( mesh, 0 );

			expect( roots.length ).toBeGreaterThanOrEqual( 2 );
			expect( roots.length ).toBeLessThanOrEqual( 3 );

			for ( const root of roots ) {

				let minimumY = Infinity;
				let shoulderY = - Infinity;
				let undergroundVertices = 0;

				for ( const vertex of root ) {
					const y = mesh.positions[ vertex * 3 + 1 ]!;
					minimumY = Math.min( minimumY, y );
					shoulderY = Math.max( shoulderY, y );
					if ( y < 0 ) undergroundVertices ++;
				}

				expect( minimumY ).toBeLessThan( 0 );
				expect( undergroundVertices ).toBeGreaterThan( root.length / 2 );
				expect( shoulderY / data.bounds.height ).toBeGreaterThanOrEqual( 0.03 );
				expect( shoulderY / data.bounds.height ).toBeLessThanOrEqual( 0.08 );

			}

		}

	} );

	it( 'keeps carrot roots farther apart than their maximum diameter for seeds 1 through 20', () => {

		for ( let seed = 1; seed <= 20; seed ++ ) {

			const mesh = generateCarrotData( { seed } ).lods[ 0 ]!;
			const roots = getPartComponents( mesh, 0 );
			const centers = roots.map( ( root ) => {
				let x = 0;
				let z = 0;
				for ( const vertex of root ) {
					x += mesh.positions[ vertex * 3 ]!;
					z += mesh.positions[ vertex * 3 + 2 ]!;
				}
				return [ x / root.length, z / root.length ] as const;
			} );
			let maximumDiameter = 0;

			expect( roots.length ).toBeGreaterThanOrEqual( 2 );
			expect( roots.length ).toBeLessThanOrEqual( 3 );

			for ( const root of roots ) {
				for ( let first = 0; first < root.length; first ++ ) {
					for ( let second = first + 1; second < root.length; second ++ ) {
						const firstX = mesh.positions[ root[ first ]! * 3 ]!;
						const firstZ = mesh.positions[ root[ first ]! * 3 + 2 ]!;
						const secondX = mesh.positions[ root[ second ]! * 3 ]!;
						const secondZ = mesh.positions[ root[ second ]! * 3 + 2 ]!;
						maximumDiameter = Math.max( maximumDiameter, Math.hypot( firstX - secondX, firstZ - secondZ ) );
					}
				}
			}

			for ( let first = 0; first < centers.length; first ++ ) {
				for ( let second = first + 1; second < centers.length; second ++ ) {
					expect( Math.hypot( centers[ first ]![ 0 ] - centers[ second ]![ 0 ], centers[ first ]![ 1 ] - centers[ second ]![ 1 ] ) ).toBeGreaterThan( maximumDiameter );
				}
			}

		}

	} );

	it( 'attaches a stem near the shoulder of every carrot root', () => {

		const data = generateCarrotData( { seed: 17 } );
		const mesh = data.lods[ 0 ]!;
		const rootComponents = getPartComponents( mesh, 0 );
		const stemVertices = getPartVertices( mesh, 1 );

		for ( const root of rootComponents ) {

			const shoulderY = Math.max( ...root.map( ( vertex ) => mesh.positions[ vertex * 3 + 1 ]! ) );
			expect( shoulderY / data.bounds.height ).toBeGreaterThanOrEqual( 0.03 );
			expect( shoulderY / data.bounds.height ).toBeLessThanOrEqual( 0.08 );
			const shoulderVertices = root.filter( ( vertex ) => Math.abs( mesh.positions[ vertex * 3 + 1 ]! - shoulderY ) < 1e-6 );
			const shoulderX = shoulderVertices.reduce( ( total, vertex ) => total + mesh.positions[ vertex * 3 ]!, 0 ) / shoulderVertices.length;
			const shoulderZ = shoulderVertices.reduce( ( total, vertex ) => total + mesh.positions[ vertex * 3 + 2 ]!, 0 ) / shoulderVertices.length;
			const attachedStem = stemVertices.some( ( vertex ) => {
				const x = mesh.positions[ vertex * 3 ]!;
				const y = mesh.positions[ vertex * 3 + 1 ]!;
				const z = mesh.positions[ vertex * 3 + 2 ]!;
				return Math.abs( y - shoulderY ) < data.bounds.height * 0.03 && Math.hypot( x - shoulderX, z - shoulderZ ) < data.bounds.height * 0.06;
			} );

			expect( attachedStem ).toBe( true );

		}

	} );

	it( 'builds curved paired lace leaves above every carrot root', () => {

		const data = generateCarrotData( { seed: 17 } );
		const mesh = data.lods[ 0 ]!;
		const rootComponents = getPartComponents( mesh, 0 );
		const leafComponents = getPartComponents( mesh, 2 );
		const stemVertices = getPartVertices( mesh, 1 );
		const texture = data.textures.leaf!;
		const leafVertices = getPartVertices( mesh, 2 );
		let minimumX = Infinity;
		let maximumX = - Infinity;
		let minimumZ = Infinity;
		let maximumZ = - Infinity;
		let opaquePixels = 0;
		let minimumTone = Infinity;
		let maximumTone = - Infinity;
		let connectedMidribRows = 0;
		let maximumRowWidth = 0;

		for ( const vertex of leafVertices ) {

			const x = mesh.positions[ vertex * 3 ]!;
			const z = mesh.positions[ vertex * 3 + 2 ]!;
			minimumX = Math.min( minimumX, x );
			maximumX = Math.max( maximumX, x );
			minimumZ = Math.min( minimumZ, z );
			maximumZ = Math.max( maximumZ, z );

		}

		for ( const component of leafComponents ) expect( component ).toHaveLength( 8 );

		for ( let y = 0; y < texture.height; y ++ ) {

			let rowMinimum = texture.width;
			let rowMaximum = - 1;

			for ( let x = 0; x < texture.width; x ++ ) {

				const offset = ( y * texture.width + x ) * 4;
				if ( texture.data[ offset + 3 ] !== 255 ) continue;

				opaquePixels ++;
				minimumTone = Math.min( minimumTone, texture.data[ offset ]! / 255 );
				maximumTone = Math.max( maximumTone, texture.data[ offset ]! / 255 );
				rowMinimum = Math.min( rowMinimum, x );
				rowMaximum = Math.max( rowMaximum, x );

				if ( x >= 122 && x <= 134 ) connectedMidribRows ++;

			}

			if ( rowMaximum >= rowMinimum ) maximumRowWidth = Math.max( maximumRowWidth, rowMaximum - rowMinimum + 1 );

		}
		expect( rootComponents.length ).toBeGreaterThanOrEqual( 2 );
		expect( rootComponents.length ).toBeLessThanOrEqual( 3 );
		expect( leafComponents ).toHaveLength( rootComponents.length * 4 );
		expect( leafVertices ).toHaveLength( leafComponents.length * 8 );
		expect( stemVertices.length ).toBeGreaterThan( rootComponents.length * 20 );
		expect( Math.max( maximumX - minimumX, maximumZ - minimumZ ) / data.bounds.height ).toBeGreaterThanOrEqual( 0.8 );
		expect( Math.max( maximumX - minimumX, maximumZ - minimumZ ) / data.bounds.height ).toBeLessThanOrEqual( 1.0 );
		expect( connectedMidribRows ).toBeGreaterThan( texture.height * 0.9 );
		expect( opaquePixels / ( texture.width * texture.height ) ).toBeGreaterThan( 0.05 );
		expect( opaquePixels / ( texture.width * texture.height ) ).toBeLessThan( 0.3 );
		expect( maximumRowWidth ).toBeLessThan( 210 );
		expect( minimumTone ).toBeGreaterThan( 0.6 );
		expect( maximumTone - minimumTone ).toBeLessThan( 0.35 );

	} );

	it( 'keeps cabbage leaves from crossing each other or the head', () => {

		const mesh = generateCabbageData( { seed: 9 } ).lods[ 0 ]!;
		const leafComponents = getPartComponents( mesh, 0 ).map( ( component ) => component.sort( ( a, b ) => a - b ) ).sort( ( a, b ) => a[ 0 ]! - b[ 0 ]! );
		const innerLeaves = leafComponents.slice( 0, 6 );
		const outerLeaves = leafComponents.slice( 6 );
		const leafVertices = leafComponents.flat();
		const headVertices = getPartVertices( mesh, 1 );
		const headBounds = [ 0, 1, 2 ].map( ( axis ) => {
			const values = headVertices.map( ( vertex ) => mesh.positions[ vertex * 3 + axis ]! );
			return [ Math.min( ...values ), Math.max( ...values ) ];
		} );
		const center = headBounds.map( ( bounds ) => ( bounds[ 0 ]! + bounds[ 1 ]! ) * 0.5 );
		const radius = headBounds.map( ( bounds ) => ( bounds[ 1 ]! - bounds[ 0 ]! ) * 0.5 );
		const insideHead = ( vertex: number ) => {
			const d = [ 0, 1, 2 ].map( ( axis ) => ( mesh.positions[ vertex * 3 + axis ]! - center[ axis ]! ) / radius[ axis ]! );
			return d.reduce( ( sum, value ) => sum + value * value, 0 ) < 1 - 1e-4;
		};
		expect( innerLeaves.map( ( leaf ) => leaf.length ) ).toEqual( Array( 6 ).fill( 24 ) );
		expect( outerLeaves.map( ( leaf ) => leaf.length ) ).toEqual( Array( 8 ).fill( 25 ) );
		const headMinY = headBounds[ 1 ]![ 0 ]!;
		const headMaxY = headBounds[ 1 ]![ 1 ]!;
		const innerMaxY = Math.max( ...innerLeaves.flat().map( ( vertex ) => mesh.positions[ vertex * 3 + 1 ]! ) );
		const innerHeightRatio = ( innerMaxY - headMinY ) / ( headMaxY - headMinY );
		const innerLeafAngles = innerLeaves.map( ( leaf ) => {
			const angles = leaf.slice( 12, 16 ).map( ( vertex ) => Math.atan2(
				( mesh.positions[ vertex * 3 + 2 ]! - center[ 2 ]! ) / radius[ 2 ]!,
				( mesh.positions[ vertex * 3 ]! - center[ 0 ]! ) / radius[ 0 ]!,
			) );
			const span = angles.slice( 1 ).reduce( ( total, angle, index ) => {
				const difference = angle - angles[ index ]!;
				return total + Math.atan2( Math.sin( difference ), Math.cos( difference ) );
			}, 0 );
			const middle = leaf[ 14 ]!;
			const angle = Math.atan2(
				( mesh.positions[ middle * 3 + 2 ]! - center[ 2 ]! ) / radius[ 2 ]!,
				( mesh.positions[ middle * 3 ]! - center[ 0 ]! ) / radius[ 0 ]!,
			);
			return { angle, span };
		} );
		const orderedInnerLeaves = innerLeafAngles.sort( ( a, b ) => a.angle - b.angle );
		const innerLeavesOverlap = orderedInnerLeaves.every( ( leaf, index ) => {
			const next = orderedInnerLeaves[ ( index + 1 ) % orderedInnerLeaves.length ]!;
			const gap = next.angle - leaf.angle + ( index === orderedInnerLeaves.length - 1 ? Math.PI * 2 : 0 );
			return gap < ( leaf.span + next.span ) * 0.5;
		} );
		const leaves = leafComponents.map( ( component ) => {
			const vertices = component;
			const vertexSet = new Set( vertices );
			const triangles: number[][] = [];

			for ( let index = 0; index < mesh.indices.length; index += 3 ) {
				const triangle = [ mesh.indices[ index ]!, mesh.indices[ index + 1 ]!, mesh.indices[ index + 2 ]! ];
				if ( triangle.every( ( vertex ) => vertexSet.has( vertex ) ) ) triangles.push( triangle );
			}

			return { vertices, triangles };
		} );
		const pos = ( vertex: number ) => [ mesh.positions[ vertex * 3 ]!, mesh.positions[ vertex * 3 + 1 ]!, mesh.positions[ vertex * 3 + 2 ]! ];
		const sub = ( a: number[], b: number[] ) => a.map( ( value, axis ) => value - b[ axis ]! );
		const dot = ( a: number[], b: number[] ) => a.reduce( ( sum, value, axis ) => sum + value * b[ axis ]!, 0 );
		const cross = ( a: number[], b: number[] ) => [ a[ 1 ]! * b[ 2 ]! - a[ 2 ]! * b[ 1 ]!, a[ 2 ]! * b[ 0 ]! - a[ 0 ]! * b[ 2 ]!, a[ 0 ]! * b[ 1 ]! - a[ 1 ]! * b[ 0 ]! ];
		const hit = ( p: number[], q: number[], a: number[], b: number[], c: number[] ) => {
			const direction = sub( q, p );
			const e1 = sub( b, a );
			const e2 = sub( c, a );
			const h = cross( direction, e2 );
			const determinant = dot( e1, h );
			if ( Math.abs( determinant ) < 1e-9 ) return false;
			const inverse = 1 / determinant;
			const s = sub( p, a );
			const u = dot( s, h ) * inverse;
			if ( u < 0 || u > 1 ) return false;
			const r = cross( s, e1 );
			const v = dot( direction, r ) * inverse;
			if ( v < 0 || u + v > 1 ) return false;
			const t = dot( e2, r ) * inverse;
			return t > 1e-5 && t < 1 - 1e-5;
		};
		let intersectingPairs = 0;

		for ( let first = 0; first < leaves.length; first ++ ) {
			for ( let second = first + 1; second < leaves.length; second ++ ) {
				// 外葉の付け根は内葉に少し重ねる（2026-11-05 ユーザー指示）ので、内葉と外葉の組は数えない。
				if ( ( first < innerLeaves.length ) !== ( second < innerLeaves.length ) ) continue;
				let intersects = false;
				for ( const aTriangle of leaves[ first ]!.triangles ) {
					const a = aTriangle.map( pos );
					for ( const bTriangle of leaves[ second ]!.triangles ) {
						const b = bTriangle.map( pos );
						for ( let edge = 0; edge < 3; edge ++ ) {
							if ( hit( a[ edge ]!, a[ ( edge + 1 ) % 3 ]!, b[ 0 ]!, b[ 1 ]!, b[ 2 ]! ) || hit( b[ edge ]!, b[ ( edge + 1 ) % 3 ]!, a[ 0 ]!, a[ 1 ]!, a[ 2 ]! ) ) intersects = true;
						}
					}
				}
				if ( intersects ) intersectingPairs ++;
			}
		}

		const insideHeadVertices = leafVertices.filter( insideHead );
		expect( headVertices ).toHaveLength( 67 );
		expect( insideHeadVertices ).toHaveLength( 0 );
		// 内葉は結球の上のほうまで包み、先を外へ開く（Happy Cartoon Field のキャベツ）。
		expect( innerHeightRatio ).toBeGreaterThanOrEqual( 0.8 );
		expect( innerHeightRatio ).toBeLessThanOrEqual( 0.92 );
		expect( innerLeafAngles.every( ( leaf ) => leaf.span > Math.PI / 3 ) ).toBe( true );
		expect( innerLeavesOverlap ).toBe( true );
		expect( intersectingPairs ).toBe( 0 );

	} );

	it( 'lifts cabbage outer leaves before they settle flat onto the ground', () => {

		const data = generateCabbageData( { seed: 9 } );
		const mesh = data.lods[ 0 ]!;
		const leaves = getPartComponents( mesh, 0 ).map( ( component ) => component.sort( ( a, b ) => a - b ) ).sort( ( a, b ) => a[ 0 ]! - b[ 0 ]! ).slice( 6 );

		for ( let index = 0; index < leaves.length; index ++ ) {

			const leaf = leaves[ index ]!;
			const centerY = ( row: number ) => mesh.positions[ leaf[ row * 5 + 2 ]! * 3 + 1 ]!;
			const base = centerY( 0 );
			const shoulder = centerY( 1 );
			const rising = centerY( 2 );
			const falling = centerY( 3 );
			const tip = centerY( 4 );

			expect( base ).toBeGreaterThan( 0 );
			expect( shoulder ).toBeGreaterThan( base );
			expect( rising ).toBeGreaterThan( base );
			expect( rising ).toBeGreaterThan( shoulder );
			expect( falling ).toBeLessThan( rising );
			// 外葉は 2 段。下の段は先が地面に着き、上の段は先を少し浮かせて下の段に重ねる。
			if ( index % 2 === 0 ) expect( tip ).toBeCloseTo( 0, 6 );
			else expect( tip ).toBeLessThan( data.bounds.height * 0.06 );

		}

	} );

	it( 'varies cabbage outer leaf angles while keeping inner leaves outside the head', () => {

		let variedOuterAngles = 0;
		let innerHeadIntrusions = 0;

		for ( let seed = 1; seed <= 20; seed ++ ) {

			const mesh = generateCabbageData( { seed } ).lods[ 0 ]!;
			const leafComponents = getPartComponents( mesh, 0 ).map( ( component ) => component.sort( ( a, b ) => a - b ) ).sort( ( a, b ) => a[ 0 ]! - b[ 0 ]! );
			const innerLeaves = leafComponents.slice( 0, 6 );
			const leaves = leafComponents.slice( 6 );
			const headVertices = getPartVertices( mesh, 1 );
			const headBounds = [ 0, 1, 2 ].map( ( axis ) => {
				const values = headVertices.map( ( vertex ) => mesh.positions[ vertex * 3 + axis ]! );
				return [ Math.min( ...values ), Math.max( ...values ) ];
			} );
			const center = headBounds.map( ( bounds ) => ( bounds[ 0 ]! + bounds[ 1 ]! ) * 0.5 );
			const radius = headBounds.map( ( bounds ) => ( bounds[ 1 ]! - bounds[ 0 ]! ) * 0.5 );

			for ( const vertex of innerLeaves.flat() ) {
				const x = ( mesh.positions[ vertex * 3 ]! - center[ 0 ]! ) / radius[ 0 ]!;
				const y = ( mesh.positions[ vertex * 3 + 1 ]! - center[ 1 ]! ) / radius[ 1 ]!;
				const z = ( mesh.positions[ vertex * 3 + 2 ]! - center[ 2 ]! ) / radius[ 2 ]!;
				if ( x * x + y * y + z * z < 1 - 1e-4 ) innerHeadIntrusions ++;
			}

			const outerAngles = leaves.map( ( component ) => {
				const x = component.slice( 0, 3 ).reduce( ( sum, vertex ) => sum + mesh.positions[ vertex * 3 ]! / 3, 0 );
				const z = component.slice( 0, 3 ).reduce( ( sum, vertex ) => sum + mesh.positions[ vertex * 3 + 2 ]! / 3, 0 );
				return Math.atan2( z, x );
			} ).sort( ( a, b ) => a - b );
			const angularGaps = outerAngles.map( ( angle, index ) => {
				const next = outerAngles[ ( index + 1 ) % outerAngles.length ]! + ( index === outerAngles.length - 1 ? Math.PI * 2 : 0 );
				return next - angle;
			} );
			if ( angularGaps.some( ( gap ) => Math.abs( gap - Math.PI / 3 ) > 0.12 ) ) variedOuterAngles ++;

		}

		expect( innerHeadIntrusions ).toBe( 0 );
		expect( variedOuterAngles ).toBeGreaterThan( 0 );

	} );

} );
