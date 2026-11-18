import { describe, expect, it } from 'vitest';
import { generateCabbageData } from '../../src/core/crops/cabbage';
import { generateCarrotData } from '../../src/core/crops/carrot';
import { addBentLeaf, fitCropMeshes } from '../../src/core/crops/crop';
import { generatePumpkinData } from '../../src/core/crops/pumpkin';
import { MeshBuilder } from '../../src/core/meshBuilder';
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
		colors: { leaf: 0x4fae35, head: 0x4fae35 },
		maxVertices: [ 400, 200, 100 ],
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
		expect( data.bounds.height ).toBe( crop.height );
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

	it( 'uses the cabbage leaf color for the head when head color is omitted', () => {

		const leafColor = 0x385c27;
		const data = generateCabbageData( { leafColor } );
		const leaf = data.parts.find( ( part ) => part.name === 'leaf' )!;
		const head = data.parts.find( ( part ) => part.name === 'head' )!;

		expect( head.defaultColor ).toBe( leaf.defaultColor );
		expect( head.defaultColor ).toBe( leafColor );

	} );

	it.each( crops )( 'fits $name proportions at small and large heights', ( crop ) => {

		const small = crop.generate( { seed: 7, height: 0.15 } );
		const large = crop.generate( { seed: 7, height: 0.8 } );

		for ( const data of [ small, large ] ) {
			validateMeshData( data.lods[ 0 ]! );
			expect( getMaximumY( data.lods[ 0 ]! ) ).toBeLessThan( data.bounds.height * 1.02 );
		}

		expect( getXZRadius( small.lods[ 0 ]! ) / small.bounds.height ).toBeCloseTo( getXZRadius( large.lods[ 0 ]! ) / large.bounds.height, 5 );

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
		expect( outerEdge.some( ( vertex ) => Math.abs( mesh.positions[ vertex * 3 + 1 ]! ) <= data.bounds.height * 0.04 ) ).toBe( true );
		expect( Math.min( ...leafVertices.map( ( vertex ) => mesh.positions[ vertex * 3 + 1 ]! ) ) ).toBeGreaterThan( - data.bounds.height * 0.08 );
		// 外葉は地面へ大きく広げる（2026-11-05 ユーザー指示で 1.3 倍）。
		expect( diameterRatio ).toBeGreaterThanOrEqual( 3.2 );
		expect( diameterRatio ).toBeLessThanOrEqual( 4 );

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

	it( 'shows two or three carrot roots above the soil for seeds 1 through 20', () => {

		for ( let seed = 1; seed <= 20; seed ++ ) {

			const mesh = generateCarrotData( { seed } ).lods[ 0 ]!;
			const rootVertices = getPartVertices( mesh, 0 );
			let minimumY = Infinity;
			let aboveGround = 0;

			for ( const vertex of rootVertices ) {
				const y = mesh.positions[ vertex * 3 + 1 ]!;
				minimumY = Math.min( minimumY, y );
				if ( y >= 0 ) aboveGround ++;
			}

			expect( minimumY ).toBeLessThan( 0 );
			expect( aboveGround ).toBeGreaterThan( rootVertices.length / 2 );

			const tips = rootVertices.filter( ( vertex ) => Math.abs( mesh.positions[ vertex * 3 + 1 ]! - minimumY ) < 1e-6 );
			const tipCenters: [ number, number ][] = [];

			for ( const vertex of tips ) {

				const tip: [ number, number ] = [ mesh.positions[ vertex * 3 ]!, mesh.positions[ vertex * 3 + 2 ]! ];
				if ( ! tipCenters.some( ( center ) => Math.hypot( center[ 0 ] - tip[ 0 ], center[ 1 ] - tip[ 1 ] ) < 0.1 * 0.4 ) ) tipCenters.push( tip );

			}

			expect( tipCenters.length ).toBeGreaterThanOrEqual( 2 );
			expect( tipCenters.length ).toBeLessThanOrEqual( 3 );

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
		expect( outerLeaves.map( ( leaf ) => leaf.length ) ).toEqual( Array( 6 ).fill( 25 ) );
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

		const mesh = generateCabbageData( { seed: 9 } ).lods[ 0 ]!;
		const leaves = getPartComponents( mesh, 0 ).map( ( component ) => component.sort( ( a, b ) => a - b ) ).sort( ( a, b ) => a[ 0 ]! - b[ 0 ]! ).slice( 6 );

		for ( const leaf of leaves ) {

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
			expect( tip ).toBeCloseTo( 0, 6 );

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
