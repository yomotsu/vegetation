import { MeshBuilder } from '../meshBuilder';
import type { Color3, MeshData, Vec3 } from '../types';

export interface BentLeaf {
	base: Vec3;
	direction: Vec3;
	side: Vec3;
	length: number;
	width: number;
	curl: number;
	cup: number;
	edgeLight?: number;
	columns: number;
	rows: number;
	uvRect: [ number, number, number, number ];
	color: Color3;
	normalBend: number;
}

function add( a: Vec3, b: Vec3 ): Vec3 {

	return [ a[ 0 ] + b[ 0 ], a[ 1 ] + b[ 1 ], a[ 2 ] + b[ 2 ] ];

}

function scale( vector: Vec3, amount: number ): Vec3 {

	return [ vector[ 0 ] * amount, vector[ 1 ] * amount, vector[ 2 ] * amount ];

}

function cross( a: Vec3, b: Vec3 ): Vec3 {

	return [
		a[ 1 ] * b[ 2 ] - a[ 2 ] * b[ 1 ],
		a[ 2 ] * b[ 0 ] - a[ 0 ] * b[ 2 ],
		a[ 0 ] * b[ 1 ] - a[ 1 ] * b[ 0 ],
	];

}

function dot( a: Vec3, b: Vec3 ): number {

	return a[ 0 ] * b[ 0 ] + a[ 1 ] * b[ 1 ] + a[ 2 ] * b[ 2 ];

}

function normalize( vector: Vec3 ): Vec3 {

	const length = Math.hypot( vector[ 0 ], vector[ 1 ], vector[ 2 ] );

	if ( length <= 1e-12 || ! Number.isFinite( length ) ) {
		throw new RangeError( '葉の方向には有限の長さが必要です' );
	}

	return scale( vector, 1 / length );

}

function getBentLeafCenter( leaf: BentLeaf, direction: Vec3, curveUp: Vec3, t: number ): Vec3 {

	const angle = leaf.curl * t;

	if ( Math.abs( leaf.curl ) <= 1e-8 ) {
		return add( leaf.base, scale( direction, leaf.length * t ) );
	}

	return add( leaf.base, scale( add( scale( direction, Math.sin( angle ) ), scale( curveUp, 1 - Math.cos( angle ) ) ), leaf.length / leaf.curl ) );

}

export function addBentLeaf( builder: MeshBuilder, leaf: BentLeaf, partIndex: number ): void {

	if ( ! Number.isInteger( leaf.columns ) || leaf.columns < 1 || ! Number.isInteger( leaf.rows ) || leaf.rows < 1 ) {
		throw new RangeError( '葉の分割数は正の整数である必要があります' );
	}

	if ( ! Number.isFinite( leaf.length ) || leaf.length <= 0 || ! Number.isFinite( leaf.width ) || leaf.width <= 0 ) {
		throw new RangeError( '葉の長さと幅は正の有限値である必要があります' );
	}

	if ( ! Number.isFinite( leaf.curl ) || ! Number.isFinite( leaf.cup ) || ! Number.isFinite( leaf.normalBend ) ) {
		throw new RangeError( '葉の反りは有限値である必要があります' );
	}

	const direction = normalize( leaf.direction );
	const sideProjection = add( leaf.side, scale( direction, - dot( leaf.side, direction ) ) );
	const side = normalize( sideProjection );
	const normal = normalize( cross( direction, side ) );
	const curveUp = normalize( cross( side, direction ) );
	const up: Vec3 = [ 0, 1, 0 ];
	const vertices: number[][] = [];

	for ( let row = 0; row <= leaf.rows; row ++ ) {

		const t = row / leaf.rows;
		const angle = leaf.curl * t;
		const tangent = Math.abs( leaf.curl ) <= 1e-8
			? scale( direction, leaf.length )
			: scale( add( scale( direction, Math.cos( angle ) ), scale( curveUp, Math.sin( angle ) ) ), leaf.length );
		const center = getBentLeafCenter( leaf, direction, curveUp, t );
		const rowVertices: number[] = [];

		for ( let column = 0; column <= leaf.columns; column ++ ) {

			const s = column / leaf.columns - 0.5;
			const position = add( add( center, scale( side, leaf.width * s ) ), scale( normal, leaf.cup * leaf.width * s * s ) );
			const across = add( scale( side, leaf.width ), scale( normal, 2 * leaf.cup * leaf.width * s ) );
			const geometricNormal = normalize( cross( tangent, across ) );
			const bentNormal = normalize( add( scale( geometricNormal, 1 - leaf.normalBend ), scale( up, leaf.normalBend ) ) );
			const uv: [ number, number ] = [
				leaf.uvRect[ 0 ] + column / leaf.columns * ( leaf.uvRect[ 2 ] - leaf.uvRect[ 0 ] ),
				leaf.uvRect[ 1 ] + t * ( leaf.uvRect[ 3 ] - leaf.uvRect[ 1 ] ),
			];
			const shade = Math.min( 1, 0.78 + 0.22 * t + ( leaf.edgeLight ?? 0 ) * Math.abs( s ) * 2 );
			const vertexColor: Color3 = [ leaf.color[ 0 ] * shade, leaf.color[ 1 ] * shade, leaf.color[ 2 ] * shade ];
			rowVertices.push( builder.addVertex( position, bentNormal, uv, vertexColor, t ) );

		}

		vertices.push( rowVertices );

	}

	builder.beginGroup( partIndex );

	for ( let row = 0; row < leaf.rows; row ++ ) {

		for ( let column = 0; column < leaf.columns; column ++ ) {

			const a = vertices[ row ]![ column ]!;
			const b = vertices[ row + 1 ]![ column ]!;
			const c = vertices[ row ]![ column + 1 ]!;
			const d = vertices[ row + 1 ]![ column + 1 ]!;
			builder.addTriangle( a, b, c );
			builder.addTriangle( b, d, c );

		}

	}

}

export function fitCropMeshes( meshes: MeshData[], height: number ): void {

	if ( ! Number.isFinite( height ) || height <= 0 || meshes.length === 0 ) {
		throw new RangeError( '野菜の高さとメッシュは有効である必要があります' );
	}

	let top = - Infinity;

	for ( let vertex = 0; vertex < meshes[ 0 ]!.positions.length; vertex += 3 ) {
		top = Math.max( top, meshes[ 0 ]!.positions[ vertex + 1 ]! );
	}

	if ( ! Number.isFinite( top ) || top <= 0 ) {
		throw new RangeError( '野菜メッシュの上端は正の有限値である必要があります' );
	}

	const fit = height / top;

	for ( const mesh of new Set( meshes ) ) {
		for ( let index = 0; index < mesh.positions.length; index ++ ) mesh.positions[ index ]! *= fit;
	}

}

export function getCropBoundsRadius( mesh: MeshData ): number {

	let radiusSquared = 0;

	for ( let index = 0; index < mesh.positions.length; index += 3 ) {
		const x = mesh.positions[ index ]!;
		const z = mesh.positions[ index + 2 ]!;
		radiusSquared = Math.max( radiusSquared, x * x + z * z );
	}

	return Math.sqrt( radiusSquared );

}
