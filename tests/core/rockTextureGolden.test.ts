import { describe, expect, it } from 'vitest';
import { hexToLinear } from '../../src/core/color';
import { bakeImpostor } from '../../src/core/impostor';
import { generatePebblesData } from '../../src/core/generators/pebbles';
import { generateRockData } from '../../src/core/generators/rock';
import type { TextureData, VegetationData } from '../../src/core/types';

function addArray( chunks: Uint8Array[], array: Float32Array | Uint32Array | Uint8Array ): void {

	chunks.push( new Uint8Array( array.buffer, array.byteOffset, array.byteLength ) );

}

async function hashBytes( bytes: Uint8Array ): Promise<string> {

	const input = new ArrayBuffer( bytes.length );
	new Uint8Array( input ).set( bytes );
	const digest = await globalThis.crypto.subtle.digest( 'SHA-256', input );
	return Array.from( new Uint8Array( digest ), ( value ) => value.toString( 16 ).padStart( 2, '0' ) ).join( '' );

}

async function hashArrays( arrays: ( Float32Array | Uint32Array | Uint8Array )[], suffix = '' ): Promise<string> {

	const chunks: Uint8Array[] = [];
	for ( const array of arrays ) addArray( chunks, array );
	if ( suffix !== '' ) chunks.push( new TextEncoder().encode( suffix ) );
	const bytes = new Uint8Array( chunks.reduce( ( total, chunk ) => total + chunk.length, 0 ) );
	let offset = 0;
	for ( const chunk of chunks ) {
		bytes.set( chunk, offset );
		offset += chunk.length;
	}
	return hashBytes( bytes );

}

async function hashes( data: VegetationData ): Promise<Record<string, unknown>> {

	const lods: string[] = [];
	for ( const mesh of data.lods ) {
		lods.push( await hashArrays( [ mesh.positions, mesh.normals, mesh.uvs, mesh.colors, mesh.windWeight, mesh.impostorCard, mesh.indices ], JSON.stringify( mesh.groups ) ) );
	}
	const colors = data.parts.map( ( part ) => hexToLinear( part.defaultColor ) );
	const impostor = bakeImpostor( data, colors, 128 );
	return {
		albedo: await hashBytes( data.textures.albedo!.data ),
		normal: await hashBytes( data.textures.normal!.data ),
		lods,
		impostor: await hashArrays( [ impostor.data ], impostor.width + 'x' + impostor.height ),
	};

}

describe( 'rock texture output goldens', () => {

	it( 'preserves texture, mesh, and impostor bytes for reference configurations', async () => {

		const expected = {
  "rock-1-default": {
    "albedo": "3a47b446b87dc694063535ad5a94045d004f512a579765485915b72c7e494814",
    "normal": "522d14c327c07831fca42601576b60cace945a18a86f631e541cddd0b5767416",
    "lods": [
      "73fdf80ae87d33cc482a8bb3bc63a06ac1829fa510462cf0b0c598e4623557cb",
      "1f7e5bdc54324fd7dbe956d20250d3958d233d63ac9a651c4b21b247aa3c3477",
      "5d24553878a761fdcfe65f2a6d13c9cab35abceeeef4b177e3fb083bdecc47c5",
      "a2a2f5127f61f47c5bb08151519824de40f1496e56f654b1ad9fe65554e3316b",
      "59756fa4af71fd9c755a4f203fc6c7797e7477d3c0355b3b9efa4ce9cb2e00ab"
    ],
    "impostor": "e3adb7e772e6ff627f418bd8f526de7e005839623c927398728a5dbfee65c628"
  },
  "rock-1-closed": {
    "albedo": "5d20003aea3082445918f338807d08bac068a2fb008fce12c58c588b451e9ab3",
    "normal": "f9c40f82559f137583fb39182fb944067686732bb3b30f60a2f5fdfdfe3de25d",
    "lods": [
      "570b71c3febc6c717d79509b673e8542278c18f03ad235de653bf84605bacba1",
      "58de894a9b92ed79c262b4442f869ef341ed4adb7b6b71d022aed3ebcd9c11b9",
      "17d0a621b37d568fbcd167f1d80a26e3e8f957a067bdc23895ba7c9fd1f98f1d",
      "945435cc199b73ab7aabc87148f71a0c36489e3b565dc94cbf2faa855c27ccce",
      "d22a440d9a5cedd8a38f1992e958b6ac10a6cb87f70c93d1afc251b4f32cf29c"
    ],
    "impostor": "a3a94e8018ff43fadab50b7d867545fd08cdfc5df27367f7c3f3f6ef534fcfe8"
  },
  "rock-1-moss": {
    "albedo": "0e511bbed1defaff781270ccbf5864ae610e8df302afd3b35972dabae43d228f",
    "normal": "0b27bcadbefdfbef60b27bf4e7ffce1e597dd9abd8eff9626a1b39d3a4b72a22",
    "lods": [
      "73fdf80ae87d33cc482a8bb3bc63a06ac1829fa510462cf0b0c598e4623557cb",
      "1f7e5bdc54324fd7dbe956d20250d3958d233d63ac9a651c4b21b247aa3c3477",
      "5d24553878a761fdcfe65f2a6d13c9cab35abceeeef4b177e3fb083bdecc47c5",
      "a2a2f5127f61f47c5bb08151519824de40f1496e56f654b1ad9fe65554e3316b",
      "59756fa4af71fd9c755a4f203fc6c7797e7477d3c0355b3b9efa4ce9cb2e00ab"
    ],
    "impostor": "000a1167673902dd8818c9b3383979693064866ac546692e868d191d68618e0c"
  },
  "rock-7-default": {
    "albedo": "a730c889b67066f14daf4a7beb115d2c328b846410b91f16c866c8d9ca47203d",
    "normal": "3a9a41860dc5cfbfb32173bcd20d232ee435ee65fe391304e470862d368564bc",
    "lods": [
      "d2fbd5dd5e73c13696233eaa907def304a2b097157d239628d94761781080ed6",
      "c9fa0b62e8227742dbf20306e45ffaecdfec6af7a8fb81e9d16c3e02b87e1add",
      "43f7cc9c8d264d3ae99bce60cc8c3803c355df7a3c696692dcda2e76e6a7f21e",
      "ec9e00cb5403be7ccdd8d4cd8063ad0bb9b6dc6398513d88ff862cab776dc423",
      "6e13ce358f7105db6f0a0e703bbbdf96d159d5483335973bd0b20c52a8f70bf7"
    ],
    "impostor": "024809f180a5b6f31b215cf3a079184a6a32d5577dddeb1544cbc57611796a22"
  },
  "rock-7-closed": {
    "albedo": "29b0deadc8fc5ea5ac5662d7335724f6a887482cd8c65454ec68d4301103684d",
    "normal": "515579fda43704c9c1e13efc5ad82d63a72394e5ae71d3f792c43ee1f7c21cf4",
    "lods": [
      "42f91dc039cd06bfc7f245f5baf30722be17633657f6bdb1117863ead3ea3796",
      "99f12fc661fa3b07d11f72e5e11d9c910ba47e13a21b4f647e1ea6e5a56384f5",
      "3c509da00c09a588d001db55a0969ea40470dc8de823c1c1b239586e63caaed1",
      "380ba03b92de7fa78fcecb20b525f64bca252ff4b01137255ee0015f14b33499",
      "5c22a227b29a5995b357e5e59c80537fca1159102a7e327c55b77ff9025310c5"
    ],
    "impostor": "23c0a65e0ed280ba28efec05892db7329d77362b32a3fb7453bdb3b7340758ad"
  },
  "rock-7-moss": {
    "albedo": "dc82669f9e23fe2847350b70e7416bd5c3c2e4a678ca1d89ade565f983c5e61b",
    "normal": "15c4b37fe5009314a0485f978ee85784bcd2bd28c3bb591cfe9e82efd3fa5c8f",
    "lods": [
      "d2fbd5dd5e73c13696233eaa907def304a2b097157d239628d94761781080ed6",
      "c9fa0b62e8227742dbf20306e45ffaecdfec6af7a8fb81e9d16c3e02b87e1add",
      "43f7cc9c8d264d3ae99bce60cc8c3803c355df7a3c696692dcda2e76e6a7f21e",
      "ec9e00cb5403be7ccdd8d4cd8063ad0bb9b6dc6398513d88ff862cab776dc423",
      "6e13ce358f7105db6f0a0e703bbbdf96d159d5483335973bd0b20c52a8f70bf7"
    ],
    "impostor": "86d5617ca83ad7d8051ddf9235573747f3ab922280c96f8504441933ab6d656f"
  },
  "rock-21-default": {
    "albedo": "9bdd19145a6e5bfde1e408a84a8e0cc550d4824075778d636ab06b92cd470f85",
    "normal": "154a7350e8dd5138977bc1746547bb27a54bb2b45662fc7f287511bc6a16b95a",
    "lods": [
      "0f6b2e741adaef8f89222991913fb1e68faf0afaecf8e9b89bcfbc22b145f9d1",
      "e801a80d1cc7fafadc47e11ee7a77cbe151f6219df4e5c83d1d429c5c9056871",
      "a2482f01087a482b77bd0e335d53ed954414f1e31efffa7127660270cbcf6e8e",
      "7a8061adb287b1c54d3fd1717250c6c968becf09aa47218dbe94d8cbb369ef43",
      "2b11e62a7d582b962d3e6b1f719b453d1a1160531fd9d70d4ab5d5a78be7f9c5"
    ],
    "impostor": "08e882719a5c80f43a66460c5a129afc2e4f49f0fd3340a50811ff342f328ea5"
  },
  "rock-21-closed": {
    "albedo": "d67066bc0512f0c949d8be8aa324121ef6872575a96e884c0513114869412cb9",
    "normal": "658a32b4471301410a9c247da03ac4352eab9b1e52164c0f48371bd065dc3b81",
    "lods": [
      "1c2b6ba96c0ad72003541c3da51cd9e31cc0a4a83bd32f2a36e16fd7bc5e7e36",
      "0de3402671b5ab837bb1273201798c6f1d04edf5ed92421c1434d01168bc66d5",
      "2953aba65d260eed113f3f3ac24b35a2e2d4bee73f664ff50bf0003b04386a6c",
      "7b44fff7c6ba6b6cfe5fe7290dbcb45f246fdd699dcbe804b9c351363fb83bad",
      "3ae57ec27bef2f3cbb02ec05f01bf346908d2671c645224fd4a1b70dd37978ba"
    ],
    "impostor": "1831d1331603ace189df80755e8bebf98b33e0d7b135cc530fd1249240bb6921"
  },
  "rock-21-moss": {
    "albedo": "d44730caa6ff3a39ee6575fa2cbf7b0c992ff952f0860571f44d3bdf042c4b09",
    "normal": "6dfca78b4b2b0cd19086129cf261d1e1c188b4ff4315a6a90b1b6ce1296099fd",
    "lods": [
      "0f6b2e741adaef8f89222991913fb1e68faf0afaecf8e9b89bcfbc22b145f9d1",
      "e801a80d1cc7fafadc47e11ee7a77cbe151f6219df4e5c83d1d429c5c9056871",
      "a2482f01087a482b77bd0e335d53ed954414f1e31efffa7127660270cbcf6e8e",
      "7a8061adb287b1c54d3fd1717250c6c968becf09aa47218dbe94d8cbb369ef43",
      "2b11e62a7d582b962d3e6b1f719b453d1a1160531fd9d70d4ab5d5a78be7f9c5"
    ],
    "impostor": "375906d97730fa7fcfeb454a9a2d6fa7033e79683cc783646157f17637a0aac7"
  },
  "rock-42-default": {
    "albedo": "7d25d3e3da35674aa4f2004c086928e5ce446741c407d09f3c53bb70233bcda0",
    "normal": "a24c5dba8d62cec114cde647543d59339656d4e9cbe4895f42bc454c990ef839",
    "lods": [
      "60f0e2b8e38db2bc3da72ec09dd4bcf971e90dc75de634a5c66b03fa5637a82a",
      "86b09822f30319850d9aedaf23191952efb44f82a91533bcfadd37cf35625881",
      "674b81be56862d593982b7b043d3e5ee42ec0aa9e2de3763558c8d20f1555839",
      "19cb19126401b278eceb218047fedea4b612aea1d84ba99976c395e019c3ad6b",
      "92a840db4151c37e2e8a70acddc4360ea0dd87374d5ee1d18d42371b5e781bf9"
    ],
    "impostor": "374379dea4b47a0e93ee056c9f4b26080ccf3694bdeef1d95ade7bcb68314d1e"
  },
  "rock-42-closed": {
    "albedo": "21b5b959126138bb2225e8272ed1c805cec0bb3404eba2b2f78a6e42316cc7e5",
    "normal": "935aa7e6ba8ec38f65521345ac397ba6e8c0920d72987a2bf738ab261d1f0148",
    "lods": [
      "f624adf65198366f84c1b0de537d8153660dc46469b2ac06ca2b0ace6e164e63",
      "611c5bae066a0d8ffb9025034f57e98ceb077489ddbf87456557786b14080282",
      "9d35ef36ed9dba7ff5346368dee0451404ee72ff5d370607ea0cbeb693488f6e",
      "6f089759b819e3c664cd2268050da8664bcd84775ad6ff7207f3b32624493b8a",
      "a6d301832807cc8d547bb6f5ec420e141e4b43d2c2db277757da2226e4c66e43"
    ],
    "impostor": "04a519a5a5ded745e6dfa8fa08edaf0bdd0f947c0d7c383492344575fc9f5fd1"
  },
  "rock-42-moss": {
    "albedo": "c49da5ad541358afafd41483a4d617d91d4cfb915fb2509634288431a2d57722",
    "normal": "bb056d34799a240d9e20b3aeb80e37a9ca17748184a2e92ad9d832ca81054468",
    "lods": [
      "60f0e2b8e38db2bc3da72ec09dd4bcf971e90dc75de634a5c66b03fa5637a82a",
      "86b09822f30319850d9aedaf23191952efb44f82a91533bcfadd37cf35625881",
      "674b81be56862d593982b7b043d3e5ee42ec0aa9e2de3763558c8d20f1555839",
      "19cb19126401b278eceb218047fedea4b612aea1d84ba99976c395e019c3ad6b",
      "92a840db4151c37e2e8a70acddc4360ea0dd87374d5ee1d18d42371b5e781bf9"
    ],
    "impostor": "a9d2d33d115611036ea26957b168fea4e5eace79ef1c9763d44e0fd89b3d74cf"
  },
  "pebbles-1-default": {
    "albedo": "a4720bf58f309223e30dd754f290fb71fe0575435589781427a8eedfdc80c852",
    "normal": "1c1ddae14e6e17038010613de50f8b68d9962e9b930da7b66eb6dbdd7a3b21d6",
    "lods": [
      "77f1e0c31d1e63301b12ac6821a67e15b1f21a05e241d382d7c8547b91c254e2",
      "78697e3934ad1b4131617e926b185f68a17f6aed27b65a880cb6ac81554f9fc9",
      "5cb10f4acac7dfbc9a3efa5b4e74783f49fd466be84e920523f5b8561462ddcc",
      "ab16a854318c0c68b8c20b9304c7a3dea1b4b0bd9e625fd91e0c7aa44dc2bf74",
      "984c8a7e4f3b3c35bc43dad0cf504fda78b670b5916d8c3be08992ac465fbe30"
    ],
    "impostor": "80151830a1f20c912be073a27bdc0a4d620530f0e8e4cf0bc839723873602503"
  }
};
		const actual: Record<string, unknown> = {};
		for ( const seed of [ 1, 7, 21, 42 ] ) {
			actual[ 'rock-' + seed + '-default' ] = await hashes( generateRockData( { seed } ) );
			actual[ 'rock-' + seed + '-closed' ] = await hashes( generateRockData( { seed, closeBottom: true } ) );
			actual[ 'rock-' + seed + '-moss' ] = await hashes( generateRockData( { seed, moss: 0.6 } ) );
		}
		actual[ 'pebbles-1-default' ] = await hashes( generatePebblesData( { seed: 1 } ) );
		expect( actual ).toEqual( expected );

	}, 120000 );

} );
