import type { ColorRepresentation } from 'three';
import type { KTX2LoaderLike } from '../VegetationAsset';
import type { VegetationAsset } from '../VegetationAsset';
import { VegetationMesh } from '../VegetationMesh';
import { DEFAULT_CARROT_LEAF_COLOR, DEFAULT_CARROT_ROOT_COLOR, DEFAULT_CARROT_STEM_COLOR, generateCarrotData, normalizeCarrotGenerationOptions } from '../../core/crops/carrot';
import type { CarrotOptions } from '../../core/crops/carrot';
import { colorHex, createVegetationAsset, generateVegetationAssetAsync } from '../meshShared';

export type CarrotMeshOptions = Omit<CarrotOptions, 'rootColor' | 'stemColor' | 'leafColor'> & {
	lod?: number;
	rootColor?: ColorRepresentation;
	stemColor?: ColorRepresentation;
	leafColor?: ColorRepresentation;
	compressTextures?: boolean;
	ktx2Loader?: KTX2LoaderLike;
};

function normalizeOptions( options: CarrotMeshOptions ) {

	const rootColor = colorHex( options.rootColor, DEFAULT_CARROT_ROOT_COLOR );
	const stemColor = colorHex( options.stemColor, DEFAULT_CARROT_STEM_COLOR );
	const leafColor = colorHex( options.leafColor, DEFAULT_CARROT_LEAF_COLOR );
	return normalizeCarrotGenerationOptions( { seed: options.seed, height: options.height, rootColor, stemColor, leafColor } );

}

export function generateCarrot( options: CarrotMeshOptions = {} ): VegetationAsset {

	const normalized = normalizeOptions( options );
	return createVegetationAsset( generateCarrotData( normalized.options ), normalized.colors, options );

}

export async function generateCarrotAsync( options: CarrotMeshOptions = {} ): Promise<VegetationAsset> {

	return generateVegetationAssetAsync( options, 'carrot', normalizeOptions, generateCarrot );

}

export class CarrotMesh extends VegetationMesh {

	constructor( options: CarrotMeshOptions = {} ) {

		super( generateCarrot( options ), options.lod, true );

	}

}

export type { CarrotOptions };
