import type { ColorRepresentation } from 'three';
import type { KTX2LoaderLike } from '../VegetationAsset';
import type { VegetationAsset } from '../VegetationAsset';
import { VegetationMesh } from '../VegetationMesh';
import { DEFAULT_CABBAGE_LEAF_COLOR, generateCabbageData, normalizeCabbageGenerationOptions } from '../../core/crops/cabbage';
import type { CabbageOptions } from '../../core/crops/cabbage';
import { colorHex, createVegetationAsset, generateVegetationAssetAsync } from '../meshShared';

export type CabbageMeshOptions = Omit<CabbageOptions, 'leafColor' | 'headColor'> & {
	lod?: number;
	leafColor?: ColorRepresentation;
	headColor?: ColorRepresentation;
	compressTextures?: boolean;
	ktx2Loader?: KTX2LoaderLike;
};

function normalizeOptions( options: CabbageMeshOptions ) {

	const leafColor = colorHex( options.leafColor, DEFAULT_CABBAGE_LEAF_COLOR );
	const headColor = colorHex( options.headColor, leafColor );
	return normalizeCabbageGenerationOptions( { seed: options.seed, height: options.height, leafColor, headColor } );

}

export function generateCabbage( options: CabbageMeshOptions = {} ): VegetationAsset {

	const normalized = normalizeOptions( options );
	return createVegetationAsset( generateCabbageData( normalized.options ), normalized.colors, options );

}

export async function generateCabbageAsync( options: CabbageMeshOptions = {} ): Promise<VegetationAsset> {

	return generateVegetationAssetAsync( options, 'cabbage', normalizeOptions, generateCabbage );

}

export class CabbageMesh extends VegetationMesh {

	constructor( options: CabbageMeshOptions = {} ) {

		super( generateCabbage( options ), options.lod, true );

	}

}

export type { CabbageOptions };
