import { describe, expect, it } from 'vitest';
import { flowerPetalColorPresets, flowerVarietyDefaults, grassColorPresets, kinds, leafColorPresets } from '../../demo/registry';

describe( 'demo registry', () => {

	it( 'provides the green and autumn leaf color presets', () => {

		expect( leafColorPresets ).toEqual( {
			green: '#2f7d1f',
			'autumn red': '#b5361c',
			orange: '#d9781e',
			yellow: '#d8b62a',
		} );

	} );

	it( 'registers the default kind and all remaining vegetation kinds', async () => {

		const defaultAsset = await kinds[ 0 ]!.createAsync( {} );

		expect( kinds ).toHaveLength( 20 );
		expect( kinds[ 0 ]!.name ).toBe( 'Broadleaf' );
		expect( defaultAsset.data.kind ).toBe( 'broadleaf-tree' );
		defaultAsset.dispose();
		expect( kinds[ 0 ]!.colorParts ).toEqual( [ 'leaf', 'bark' ] );
		expect( kinds[ 0 ]!.options ).toEqual( { seed: 1, height: expect.any( Number ) } );
		expect( kinds[ 0 ]!.defaultColors ).toEqual( { leaf: '#4f9a2a', bark: '#8a7350' } );
		expect( kinds.slice( 0, 6 ).map( ( kind ) => kind.name ) ).toEqual( [ 'Broadleaf', 'Bush', 'Pine', 'Fir', 'Willow', 'Bamboo' ] );
		expect( kinds[ 5 ]!.group ).toBe( 'Trees' );
		expect( kinds[ 5 ]!.colorParts ).toEqual( [ 'leaf', 'bark' ] );
		expect( kinds[ 5 ]!.colorOptions ).toEqual( { leaf: 'leafColor', bark: 'barkColor' } );
		expect( kinds[ 5 ]!.options ).toEqual( { seed: 1, height: 8 } );
		const bambooAsset = kinds[ 5 ]!.create( { seed: 4 } );
		expect( bambooAsset.data.kind ).toBe( 'bamboo-tree' );
		expect( bambooAsset.data.lods ).toHaveLength( 5 );
		bambooAsset.dispose();
		expect( kinds[ 6 ]!.name ).toBe( 'Bamboo Shoot' );
		expect( kinds[ 6 ]!.group ).toBe( 'Trees' );
		expect( kinds[ 6 ]!.lodCount ).toBe( 5 );
		expect( kinds[ 7 ]!.name ).toBe( 'Rock' );
		expect( kinds[ 7 ]!.colorParts ).toEqual( [ 'rock' ] );
		expect( kinds[ 7 ]!.textureColors ).toEqual( { mossColor: '#7cb83a' } );
		expect( kinds[ 7 ]!.options ).toEqual( {
			seed: 1,
			size: 6.4,
			roughness: 1.2,
			flatness: 0.04,
			weathering: 0.35,
			closeBottom: false,
			moss: 0,
		} );
		expect( kinds[ 8 ]!.name ).toBe( 'Pebbles' );
		expect( kinds[ 8 ]!.colorParts ).toEqual( [ 'stone' ] );
		expect( kinds[ 8 ]!.textureColors ).toEqual( { mossColor: '#7cb83a' } );
		expect( kinds[ 8 ]!.options ).toEqual( {
			seed: 1,
			count: 16,
			spread: 1.6,
			size: 0.32,
			sizeVariation: 0.48,
			burial: 0.48,
			moss: 0,
		} );
		expect( kinds[ 8 ]!.create( {} ).getColor( 'stone' ).getHex() ).toBe( 0xffffff );
		expect( kinds[ 9 ]!.name ).toBe( 'Grass' );
		expect( kinds[ 9 ]!.colorParts ).toEqual( [ 'blade' ] );
		expect( kinds[ 9 ]!.colorOptions ).toEqual( { blade: 'bladeColor' } );
		expect( kinds[ 9 ]!.defaultColors ).toEqual( { blade: '#4b942b' } );
		expect( kinds[ 9 ]!.options ).toEqual( { seed: 1, height: 0.45 } );
		expect( kinds[ 9 ]!.create( {} ).getColor( 'blade' ).getHex() ).toBe( 0x4b942b );
		expect( kinds.slice( 10, 17 ).map( ( kind ) => kind.name ) ).toEqual( [ 'Allium', 'Daisy', 'Tulip', 'Poppy', 'Bluebell', 'Calla', 'Primrose' ] );
		expect( kinds.slice( 10, 17 ).every( ( kind ) => kind.group === 'Flowers' ) ).toBe( true );
		expect( kinds[ 10 ]!.flowerVariety ).toBe( 'allium' );
		expect( kinds[ 10 ]!.colorParts ).toEqual( [ 'petal', 'stem' ] );
		expect( kinds[ 10 ]!.colorOptions ).toEqual( { petal: 'petalColor', stem: 'stemColor' } );
		expect( kinds[ 10 ]!.defaultColors ).toEqual( { petal: '#8b5fbf', stem: '#2f6f1e', centerColor: '#5c3d7a' } );
		expect( kinds[ 10 ]!.textureColors ).toEqual( { centerColor: '#5c3d7a' } );
		expect( kinds[ 10 ]!.options ).toEqual( { seed: 1, count: 6, spread: 0.29, height: 0.37 } );
		expect( kinds.slice( 17 ).map( ( kind ) => kind.name ) ).toEqual( [ 'Cabbage', 'Pumpkin', 'Carrot' ] );
		expect( kinds.slice( 17 ).every( ( kind ) => kind.group === 'Crops' && kind.lodCount === 1 ) ).toBe( true );

	} );

	it( 'provides the requested grass color presets', () => {

		expect( grassColorPresets ).toEqual( { green: '#4b942b', 'dry yellow': '#b8a64a', autumn: '#a86a2c' } );

	} );

	it( 'provides the requested flower petal presets', () => {

		expect( flowerPetalColorPresets ).toEqual( {
			allium: { purple: '#8b5fbf', white: '#f1efe8', lavender: '#a98bd6', pink: '#e889b5', orange: '#d2600c' },
			daisy: { white: '#f1efe8', yellow: '#f2c230', orange: '#d2600c', red: '#c8352a' },
			tulip: { red: '#d8322a', yellow: '#f2c230', pink: '#ef7fa8', white: '#f4f1ea', orange: '#f07a28' },
			poppy: { red: '#d8281e', orange: '#f08a24', white: '#f4f1ea', pink: '#ef8fb0' },
			bluebell: { violet: '#7a5ad8', blue: '#4f7fe0', pink: '#ec90c0', white: '#f2f0f6' },
			calla: { white: '#f4f1e8', yellow: '#f2c94a', pink: '#ee9ab8', purple: '#6e3a8a' },
			primrose: { yellow: '#f2d24a', pink: '#f08ab8', purple: '#9a6ad8', white: '#f6f2e6' },
		} );

	} );

	it( 'stores the documented defaults for each selectable flower type', () => {

		expect( flowerVarietyDefaults ).toEqual( {
			allium: { count: 6, spread: 0.29, height: 0.37, petal: '#8b5fbf', centerColor: '#5c3d7a' },
			daisy: { count: 6, spread: 0.37, height: 0.285, petal: '#f1efe8', centerColor: '#c99d2b' },
			tulip: { count: 4, spread: 0.3, height: 0.36, petal: '#d8322a', centerColor: '#000000' },
			poppy: { count: 3, spread: 0.28, height: 0.42, petal: '#d8281e', centerColor: '#1e1a18' },
			bluebell: { count: 3, spread: 0.28, height: 0.36, petal: '#7a5ad8', centerColor: '#2f6f1e' },
			calla: { count: 3, spread: 0.3, height: 0.42, petal: '#f4f1e8', centerColor: '#f0c030' },
			primrose: { count: 4, spread: 0.26, height: 0.12, petal: '#f2d24a', centerColor: '#c0a020' },
		} );
		expect( Object.keys( flowerPetalColorPresets ) ).toEqual( [ 'allium', 'daisy', 'tulip', 'poppy', 'bluebell', 'calla', 'primrose' ] );

	} );

} );
