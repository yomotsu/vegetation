import type { ColorRepresentation } from 'three';
import type { KTX2LoaderLike } from '../VegetationAsset';
import type { VegetationAsset } from '../VegetationAsset';
import { VegetationMesh } from '../VegetationMesh';
import { DEFAULT_PUMPKIN_FRUIT_COLOR, DEFAULT_PUMPKIN_LEAF_COLOR, DEFAULT_PUMPKIN_STALK_COLOR, DEFAULT_PUMPKIN_VINE_COLOR, generatePumpkinData, normalizePumpkinGenerationOptions } from '../../core/crops/pumpkin';
import type { PumpkinOptions } from '../../core/crops/pumpkin';
import { colorHex, createVegetationAsset, generateVegetationAssetAsync } from '../meshShared';

export type PumpkinMeshOptions = Omit<PumpkinOptions, 'fruitColor' | 'stalkColor' | 'vineColor' | 'leafColor'> & {
	lod?: number;
	fruitColor?: ColorRepresentation;
	stalkColor?: ColorRepresentation;
	vineColor?: ColorRepresentation;
	leafColor?: ColorRepresentation;
	compressTextures?: boolean;
	ktx2Loader?: KTX2LoaderLike;
};

function normalizeOptions( options: PumpkinMeshOptions ) {

	const fruitColor = colorHex( options.fruitColor, DEFAULT_PUMPKIN_FRUIT_COLOR );
	const stalkColor = colorHex( options.stalkColor, DEFAULT_PUMPKIN_STALK_COLOR );
	const vineColor = colorHex( options.vineColor, DEFAULT_PUMPKIN_VINE_COLOR );
	const leafColor = colorHex( options.leafColor, DEFAULT_PUMPKIN_LEAF_COLOR );
	return normalizePumpkinGenerationOptions( { seed: options.seed, height: options.height, fruitColor, stalkColor, vineColor, leafColor } );

}

export function generatePumpkin( options: PumpkinMeshOptions = {} ): VegetationAsset {

	const normalized = normalizeOptions( options );
	return createVegetationAsset( generatePumpkinData( normalized.options ), normalized.colors, options );

}

export async function generatePumpkinAsync( options: PumpkinMeshOptions = {} ): Promise<VegetationAsset> {

	return generateVegetationAssetAsync( options, 'pumpkin', normalizeOptions, generatePumpkin );

}

export class PumpkinMesh extends VegetationMesh {

	constructor( options: PumpkinMeshOptions = {} ) {

		super( generatePumpkin( options ), options.lod, true );

	}

}

export type { PumpkinOptions };
