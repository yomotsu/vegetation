# vegetation — ランタイム植生メッシュ生成ライブラリ 設計

## 意図

terrain-gen / terrain-kit のような地形の上に、木・草・岩などを数千個散らすゲームフィールドを作りたい。
現状の植生は Blender で作った glTF + テクスチャのアセットで、LOD ごと・種類ごとにファイルが増える。

このライブラリは **植生オブジェクトをモデルファイルなしでランタイムに生成する** TS パッケージ。

- ファイル容量を節約する（モデル・テクスチャのアセットを配信しない）
- ローポリだが見栄えが良い
- 全種類で LOD0〜LOD4 を持つ
- three.js の Mesh としてそのまま使える

```ts
import { TreeMesh } from 'vegetation';

const tree = new TreeMesh( { seed: 3, leafColor: '#5a8f3a' } );
scene.add( tree );
```

## ゴール

1. 6 種類の植生を生成する: **grass / tree / flowers / bush / pebbles / rock**
2. 各種類に **LOD0〜LOD4** を用意する
   - LOD0 は参考アセット（terrain-gen `assets/vegetation/`）と同程度の精度
   - LOD4 はビルボード（板ポリ）
3. 生成結果は three.js の `Mesh`。`new TreeMesh()` のように使える
4. 花や葉の色などをユーザーが変えられる
5. **tree と rock はコライダ用ジオメトリも同時に生成する**。tree のコライダは幹のみ
6. インスタンス化（`InstancedMesh`）するかどうかはユーザーが決める。ただしインスタンス化して使うことが多い前提で、LOD ごとの geometry / material を単体で取り出せるようにする
7. **WebGLRenderer と WebGPURenderer の両方で動く**
8. three.js でプレビューできる **デモ HTML** を同梱する

## 非ゴール

- 地形上への配置・散布（ブルーノイズ配置、密度マップ、チャンクストリーミング等）。これは terrain-kit 側の責務
- 物理エンジンとの結合。コライダは `BufferGeometry` として返すだけで、meshwalk / rapier 等への登録は利用側
- 風（揺れ）のシェーダー。v1 では入れない（※Claude の判断。後から追加しやすいよう、揺れ用の重みを頂点属性に持たせるかは実装者判断）
- glTF 等へのエクスポート
- Ivy（参考アセットにはあるが今回の対象外）

## アンチゴール（技術的に動いてもこうなったら失敗）

- 生成に時間がかかりすぎて、数種類×数バリエーションの生成でページ起動が目に見えて止まる
- 同じ `seed` で毎回違う形になる（決定的でない）
- 片方のレンダラーでしか正しく表示されない
- LOD 間で色・シルエットが大きく変わり、切り替えがはっきり見える
- 色を変えるたびにジオメトリの再生成が必要になる

## 参考アセットの精度（LOD0 の目安）

terrain-gen `assets/vegetation/` の三角形数:

| 種類 | LOD0 | LOD1 | LOD2 | LOD4 | COL |
|---|---|---|---|---|---|
| Tree01 | 760 | 368 | 176 | 6〜12 | 28 |
| Rock01/02 | ~500 | ~250 | ~80〜100 | 6〜12 | ~80〜100 |
| Pebbles01 | ~500 | ~150 | – | 6〜12 | – |
| Grass03 | 44 | 30 | 24 | 6〜12 | – |
| Flowers01/02 | 96〜120 | 24〜48 | – | 6〜12 | – |

参考アセットはテクスチャ（albedo + アルファマスク）で葉・草を描いている。bush の参考は terrain-kit `assets/vegetation/bush/`（40〜700 tris）。
LOD3 は参考アセットに無いので、LOD2 と LOD4 の中間を新たに定義する（下記）。

## 決まっていること

### 使い方の形

- 種類ごとにクラスを提供する。木は `BroadleafTreeMesh` / `BushMesh` / `PineTreeMesh` / `FirTreeMesh` / `WillowTreeMesh`、花は `AlliumMesh` / `DaisyMesh` / `TulipMesh` / `PoppyMesh` / `BluebellMesh` / `CallaMesh` / `PrimroseMesh`。汎用 `FlowersMesh` も後方互換のため残し、`variety` を受け取る
- デモの kind セレクトは Trees / Flowers / Plants / Rocks の optgroup に種類別の項目を入れる
- 各クラスは `THREE.Mesh` を継承し、`new XxxMesh( options )` で即座に使える
- オプションで `seed` と `lod` を受け取る。同じ `seed` なら同じ形（決定的）
- 色はオプションで指定でき、生成後もマテリアル側で変更できる（ジオメトリ再生成不要）
- tree / rock はインスタンスに `collider: BufferGeometry` を持つ

### 見た目のスタイル

- **まずは stylized な見た目**で作る（参考アセットと同じ方向性）
- 将来、別スタイルとして**リアルな見た目を追加するかもしれない**。そのとき stylized を壊さずに追加できる構造にしておく（例: 形状生成とスタイル＝マテリアル・テクスチャ・頂点カラーの付け方を分離し、`style` オプションで切り替えられる余地を残す）。v1 でリアル系を実装する必要はない

### インスタンス時の LOD 切り替え

- **ユーザー（利用側）に任せる**。ライブラリは LOD ごとの geometry / parts を渡すだけで、InstancedMesh の LOD 振り分けやメモリ最適化の仕組みは提供しない
- 非インスタンス用途の `XxxMesh.createLOD()`（`THREE.LOD` を返す）は提供する

### バリエーション

- `seed` を変えると形が変わる。インスタンス化時は「種類ごとに数パターン生成して回転・拡縮で散らす」使い方を想定

### レンダラー

- WebGL と WebGPU 両対応のため、ライブラリは `three` からのみ import する（`three/webgpu` や TSL、`onBeforeCompile` は使わない）。**例外（2026-10-26）**: LOD4 のビルボード用マテリアルだけは独自シェーダー可（下記「制約」）。WebGPU 版は別エントリ `vegetation/webgpu` に置く
- マテリアルは標準の `MeshStandardMaterial` / `MeshLambertMaterial` 系に留める。WebGPURenderer は標準マテリアルを自動でノードマテリアルに変換して描画する。**変更（2026-10-25）**: Lambert は使わない。PartDef が `specularIntensity` / `ior` を持つ場合は `MeshPhysicalMaterial`（参考 glTF の葉と同じ低スペキュラ）
- terrain-kit は `three` → `three/webgpu` の alias を張っているので、その環境でも同じクラスが解決される

### デモ

- view は single / compare / scatter。RGBA と UASTC の左右比較は Rock / Fir / Allium に限られ、既定の Grass では何も表示されないため廃止した。通常表示の「UASTC textures」切り替えは残す（2026-11-01）
- ブラウザで開いて以下ができる:
  - 種類を選んで表示
  - `seed`、色を変える
  - LOD0〜LOD4 を切り替えて見比べる（並べて表示も）
  - コライダの表示切り替え（ワイヤーフレーム）
  - 地面に大量に並べて（InstancedMesh）重さを確認する
  - WebGL / WebGPU の切り替え

## Claude の判断（ユーザー未確認。違えば指摘してほしい）

### パッケージ構成

- TypeScript（strict）。ビルドは Vite ライブラリモード（ESM）+ `tsc` で型定義を出力
- `three` は peerDependency（`>=0.170`）。それ以外のランタイム依存はゼロ（乱数・ノイズは自前実装）
- テストは vitest。デモは Vite の dev サーバーで動く `demo/` ディレクトリ
- コードスタイルは参考プロジェクトと同じ mrdoob スタイル（タブ、`f( x )`、ブロック開始後の空行）。コメントは日本語

### API の詳細

```ts
// 1 つの LOD の Mesh
const tree = new TreeMesh( {
	seed: 3,
	lod: 0,            // 0〜4、既定 0
	leafColor: '#5a8f3a',
	barkColor: '#6b4a32',
} );
tree.collider;       // BufferGeometry（tree / rock のみ）

// LOD を自動で切り替えたい場合（THREE.LOD を返す。全 LOD でマテリアルを共有）
const treeLOD = TreeMesh.createLOD( { seed: 3 }, [ 0, 15, 30, 60, 120 ] );

// インスタンス化したい場合：geometry と material を単体で取り出す
const { geometries, material, collider } = generateTree( { seed: 3 } );
// geometries[ lod ] : BufferGeometry, material : Material | Material[]
const instanced = new THREE.InstancedMesh( geometries[ 2 ], material, 5000 );
```

- 複数マテリアル（例: 幹と葉）は 1 つの geometry の groups + マテリアル配列で表現する。これにより `Mesh` と `InstancedMesh` のどちらでも 1 オブジェクトで描ける
  - **変更（2026-10-25）**: three r186 の WebGPU で、groups を持つ複数マテリアルの Mesh の影描画が壊れる（影パスでバッファが破棄され描画失敗）。そのため `VegetationMesh` は「part ごとに単一マテリアルの子 Mesh」で描く（ルート = 最初の part、残りは子。castShadow / receiveShadow は子に伝播）。groups 付きの `geometries[ lod ]` も引き続き取り出せる
- 色の変更は `tree.setLeafColor( color )` のようなメソッド、または共有マテリアルの `color` を直接変更。参照共有している全インスタンスに反映される
- 原点は根元（地面との接地点）、+Y が上。単位はメートル

### 見た目の作り方

- **基本は頂点カラー + フラット寄りのシェーディング**（ローポリらしさとファイルゼロを両立）
- 葉・草・花びらのように輪郭が必要なものは、**ランタイムで生成する小さなテクスチャ**（`DataTexture`、アルファマスク）を貼ったカードを使ってよい。テクスチャは型付き配列で生成し、Canvas / DOM に依存しない（Node・Worker でも生成できる）
- テクスチャはグレースケール寄りで生成し、色はマテリアルの `color` で乗算する → 色変更が即反映
- 頂点カラーは明度・色相のゆらぎ（根元が暗い、先端が明るい等）に使う

### LOD の定義

| LOD | 内容 | 三角形数の目安（LOD0 比） |
|---|---|---|
| LOD0 | 参考アセット相当 | 100% |
| LOD1 | 細部を削減 | ~50% |
| LOD2 | 主要形状のみ | ~25% |
| LOD3 | シルエットがわかる最小限（例: 木なら幹 + 葉の塊数個） | ~10% |
| LOD4 | ビルボード。交差した 2〜3 枚の板ポリ（4〜12 tris） | – |

- LOD4 のテクスチャは **LOD0 の形状を CPU で正射影ラスタライズ** して生成する（レンダラーに依存しない、同期で生成できる）。正面・側面のシルエットと簡易ライティングを焼き込む
- LOD1〜3 は LOD0 を間引くのではなく、同じ seed から粗いパラメータで生成し直してよい（シルエットと色が揃っていれば手段は問わない）
- **確定（2026-10-26〜27、ユーザー決定）**: 上の表の LOD3 / LOD4 は次のように変わった
  - tree LOD3: 幹と葉を焼き込んだ **6 枚の板の交差**（30° 刻み、6 方向の絵をアトラスに焼く）＋真上から見た水平の板 1 枚
  - rock / pebbles LOD3: 板ではなく **超ローポリの実メッシュ**（頂点カラーは LOD0 の平均色）
  - LOD4（全種類）: **常にカメラを向く縦の板 1 枚**（Y 軸固定の円筒ビルボード）＋**真上用の水平の板 1 枚**。水平の板の高さは「上から 75% = 地面から 25%」。見下ろし角に応じてディザでクロスフェード（SpeedTree 方式）
  - InstancedMesh 用に、インスタンスをカメラに向ける CPU ヘルパー `orientBillboardInstances` を提供

### 種類ごとの形

- **tree**: **terrain-gen `assets/vegetation/Tree01_LOD0.gltf` に近い針葉樹**（2026-10-24 ユーザー決定。当初の広葉樹は置き換え）。まっすぐな 1 本の幹（木目テクスチャ）に、水平〜やや垂れた枝葉カード（針葉の枝を描いたテクスチャ、アルファマスク）が段（輪生）状に付き、上ほど短い円錐形のシルエット。葉の法線はほぼ上向き（Tree01 と同じ stylized な陰影）。テクスチャはすべてランタイム生成
- **bush**: **（2026-10-26 ユーザー決定: 今回は対象外・保留）** 地面から複数の短い枝、葉カードのクラスタ。tree の生成ロジックを共有してよい
- **grass**: ~~1 株に複数の刃。刃は先細りの細長いポリゴン、根元暗・先端明の頂点カラー~~ → 2026-10-29 確定: 刃を描いたカード 1 枚（下記「実装で確定したこと」）
- **flowers**: 茎＋花びら＋花芯。1 メッシュに数本。`petalColor` / `centerColor` / `stemColor` を指定可（2026-10-29 確定: allium / daisy。下記「実装で確定したこと」）
- **pebbles**: 小さなローポリ石を数個〜十数個まとめた 1 メッシュ。コライダなし（2026-10-27: 丸みのある川石。粒は参考 Pebbles01 と同じかそれより小さく）
- **rock**: ~~ノイズで変形した低分割球体（フラットシェーディング）~~ → 2026-10-27 確定: 不規則な多面体（下記「実装で確定したこと」）。苔は `moss` オプションで追加予定

### コライダ

- `BufferGeometry`（位置 + インデックスのみ）で返す。メッシュと同じローカル座標系
- tree: 幹のみの低分割角柱（8 角程度、30 tris 前後）。枝・葉は含めない
- rock: LOD2 相当の低ポリ（~100 tris 以下、閉じた形。メッシュの底は開いていてもコライダは閉じる）。~~凸包にはしない（凹みを残す）~~ → 形そのものが凸包ベースになったため、コライダも凸包ベース（たまに付く大きな凹みは含む）

### レビュー後に Claude が決めたこと

- **出力の形は 2 通り**:
  - `XxxMesh` は 1 つの geometry + groups + マテリアル配列（`Mesh` として 1 オブジェクトで描ける）
  - `generateXxx()` は LOD ごとに **parts 配列**（`{ geometry, material }[]`、マテリアル 1 つにつき 1 part）も返す。terrain-kit の `partsFromScene` のように「part ごとに InstancedMesh を 1 つ作る」パイプラインにそのまま流せる
  - 両者は同じマテリアルインスタンスを共有する
- **マテリアルは `MeshStandardMaterial` のみ**にする。Lambert は WebGPU 側の変換で unlit になる事例があるため使わない
- **色変更の範囲**: 利用側がマテリアルを clone した場合（例: terrain-kit の `toNodeMaterial`）、その複製には色変更が届かない。これは利用側の責務とし、README に明記する
- **LOD4 の色**: ビルボードのテクスチャには複数パーツ（葉と幹、花びらと茎など）の色とライティングを焼き込む。色を変えたときは**テクスチャだけ焼き直す**（ジオメトリは再生成しない。焼き直しは数 ms 程度に収める）。LOD3→LOD4 の切り替えで色が飛ばないよう、焼き込みは現在のマテリアル色を使う
- **WebGL の意味**: three の従来の `WebGLRenderer` と `WebGPURenderer`（WebGPU バックエンド）の両方。ライブラリは `three` のみ import するので、どちらの環境でも動く。デモは 1 ページに 2 つの three を読み込まないよう、起動コマンドを分ける（`npm run demo` = WebGL、`npm run demo:webgpu` = `three` → `three/webgpu` alias で WebGPU）
- **Worker 対応の層を最初から分ける**:
  - 内部は 2 層構造にする
    - `core/`: 純データ層。型付き配列だけを扱い、`three` に依存しない。Worker で実行でき、結果を transfer できる
    - `three/`: 上の層。core の結果を `BufferGeometry` / `Material` / `Mesh` に包む
  - Worker そのものはライブラリに含めない
- **風**: v1 では実装しない。ただし将来のため、`windWeight` 頂点属性（0 = 根元・固定、1 = 先端・最大の揺れ）を全 LOD に入れておく（terrain-kit の既存の属性名に合わせる）

## 実装者に任せること

- 乱数（mulberry32 等）・ノイズ（simplex / value noise）の具体的な実装
- 木の分岐アルゴリズムの詳細（space colonization / L-system / 単純再帰など）
- 生成テクスチャの解像度（目安 64〜256px）
- 各オプションの既定値と細かいパラメータ名
- デモの UI ライブラリ（lil-gui 等）とレイアウト
- 生成をキャッシュするか（同じ seed × オプションでジオメトリ共有）

## 制約

- **LOD4 の板（2026-10-26 ユーザー決定）**: SpeedTree 方式。縦のビルボード（横から見た絵）と水平の板（真上から見た絵）を、カメラの見下ろし角に応じてシェーダーでディザ・フェードして切り替える。このマテリアルに限り独自シェーダーを許可（WebGL は onBeforeCompile、WebGPU は `vegetation/webgpu` エントリで TSL 版を登録）

- **頂点数（2026-10-25 ユーザー決定）**: tree の各 LOD の頂点数は参考 Tree01 と同じかそれ以下（LOD0 ≤ 795、LOD1 ≤ 513、LOD2 ≤ 331）。少ないほど良いが、見た目は参考を保つこと

- 参考プロジェクトの教訓（terrain-kit `CLAUDE.md`）:
  - WebGPU で `count = 0` の可視 InstancedMesh はクラッシュする（デモで注意）
  - 量子化属性に `applyMatrix4` すると ±1 にクランプされる → 生成ジオメトリは Float32 のままにする
- 数種類 × 数 seed × 5 LOD を生成しても、ページ起動を体感で止めない程度の速さ（目安: 1 種類 1 seed の全 LOD 生成が数十 ms 以内）

## 実装で確定したこと（2026-10-24〜29）

ユーザーの決定・指摘と、それを受けた実装上の決定。経緯の詳細は作業台帳（`.superpowers/sdd/2026-10-24-vegetation/progress.md`、git 管理外）にある。

### 参考アセット

- 比較対象は `terrain-gen_old/vegetation-original/*.glb`（Tree01、Rock01/02、Pebbles01、Grass03、Flowers01/02。LOD0/1/2/4/COL、法線マップあり）
- 比較ページ `demo/_ref/index.html?ref=<glb>&kind=<tree|rock|pebbles>&seed=<n>`（git 管理外）。左に参考、右にこのライブラリの出力を並べる。カメラは (0, 6, 22) から (0, 4, 0) を見る

### 内部構成

- `src/core`: three に依存しない純データ層（型付き配列。MeshData、PartDef、VegetationData、TextureData）
  - TextureData は「行 0 = v=0（下端）」で、`flipY = false` でアップロードする
- **花の接地（2026-10-30 ユーザー指定、2026-11-01 更新）**: 葉の付け根は地面からわずかに埋める（y = -3 mm）。以前は tulip 2.5 cm・primrose 1.4 cm・poppy 1.2 cm・bluebell 0.6 cm・calla 0.4 cm 浮いていた。地面に広がるロゼット（poppy・primrose）は葉先も 6 mm まで下ろす。さらに、茎とインポスターカードの y = 0 の底面頂点を y = -10 mm まで延ばし、配置のわずかな段差で浮いて見えるのを防ぐ
- **透過方式（ユーザー決定）**: 植生オブジェクトでは alpha blending / transparency と alpha-to-coverage を使わない。抜き形状は alpha test（discard）のみで描画する
- alpha test を使う色テクスチャは CPU でカバレッジを保つ mipmap を生成し、`DataTexture.mipmaps` としてアップロードする（各段で alphaTest 以上の画素の割合を元のテクスチャにそろえる。倍率で合わせた後、同じ不透明度の画素が多くて届かない段は、不透明度の高い順にちょうど目標の数だけを閾値以上にする。遠くで細い茎・針葉・草が消えないようにするため。色変更と焼き直しのたびに作り直す）
- テクスチャの縦横は 2 のべき乗にそろえる（LOD3 のインポスターのアトラスは正方形寄りのタイル配置）。例外: 木の leafRing は 1 段 128 px を横一列（例 1280×128、幅は 4 の倍数）。2 のべき乗の正方形に詰めると 1 段 64 px になり、LOD1/2 の枝葉がまばらに見えた。花のまとめたカード（allium / tulip / calla）は、描いた後に縦だけ下の 2 のべき乗へ縮める（allium 359→256、tulip 303→256、calla 397→256 px）。上へ伸ばすと縦の画素密度が上がって GPU が粗いミップ段を選び、calla LOD2 の細い茎が遠くで消えた
- `src/three`: VegetationAsset / VegetationMesh / meshes.ts（TreeMesh、RockMesh、PebblesMesh）
- `src/webgpu`: LOD4 クロスフェードの TSL 版（`vegetation/webgpu` エントリ）
- 色の変更:
  - 葉はテクスチャを作り直す（登録制の再生成）
  - 樹皮と岩は「グレースケールのテクスチャ × マテリアルの色」の乗算
  - 樹皮の既定色は `0x6b4c32`

### tree（2026-10-26 ユーザー承認）

- 参考 Tree01 に近い針葉樹
  - 枝葉は 3×3 分割のカードで、V 字に折れて上に反る。法線は +Y 寄り。上の段ほど立ち、小さくなる
  - 頂上は枝葉で隠し、幹の先端も閉じる
- 葉のテクスチャ（モミの小枝）はランタイム生成
  - 輪郭はアンチエイリアス済みのアルファ
  - v=0 側が付け根。中心の茎は幹と同じ色で、付け根が太く、先端の手前で終わる
  - 針葉は先端へ向かうほど枝の方向にそろう
- 色合わせは描画結果の実測で行う
  - `leafBrightnessStops` を調整した
  - 葉は `MeshPhysicalMaterial`（`specularIntensity` 0.014872、`ior` 1.05）。参考 glTF と同じ設定
- 既定値
  - `height` 7.5
  - `branchCount` 10
  - `leafColor` 0x2f7d1f。デモにプリセット（緑 / 紅葉の赤 / オレンジ / 黄）あり
  - 幹を地面の下へ 0.3 ×（樹高 / 7.55）m 伸ばす（斜面用）。コライダも伸ばす。オプションにはせず固定（2026-10-29 ユーザー決定）
- 頂点数の上限: LOD0 ≤ 795、LOD1 ≤ 513、LOD2 ≤ 331。現在は 516 / 209 / 140 / 28 / 8 頂点
- LOD1 / 2 は段ごとの 5 枚の枝葉を 1 枚のお椀（扇形）にまとめる（2026-10-29 ユーザー採用）
  - テクスチャ `leafRing`: 各段の LOD0 の枝葉を真上から焼いたアトラス（1 段 128px の横一列、既定 1280×128）。UV は水平位置そのままなので LOD1 / 2 で共有できる
  - 焼くときは不透明な面同士だけで高さを比べる。透明な隙間が下の葉を消すと、付け根が空いて幹から浮いて見える
  - 縁は 10 頂点（枝葉の向き 5 + その間 5）。間の頂点を枝葉の幅 × `lodFrondFoldRatio` × 3.5 だけ持ち上げ、V 字の折れの代わりに横からの厚みを出す。この倍率は真横からの葉の量が LOD0 の 70% 以上になるように選んだ
  - LOD2: 中心 + 縁 10 = 1 段 11 頂点・10 三角形。LOD1: 中心 + t=0.4 の 5 点 + 縁 10 = 16 頂点・20 三角形
  - 頂上の 1 枚（leader）は従来どおり `leaf` パートのカード。LOD1 / 2 はパートが 1 つ増える（draw call +1）
  - 葉の色を変えると `leafRing` も焼き直す（`tree-leaf-ring` 生成器）
  - 真上から見ると LOD0 より葉が 15〜20% 少ない（128px に焼くため細い針葉が欠ける）
- LOD3 / 4 のインポスターは視線角度によるディザの切り替えをせず、縦・上面のカードを常に描く（2026-10-29 ユーザー採用。rock / pebbles も同様。切り替えが残るのは flowers のみ）
  - パートの `impostorFade: false` で指定する
  - カメラを向く LOD4 の縦カードは、影を描くときだけ光源へ向ける。視点カメラの向きのままだと、オービットに合わせて影の幅と位置が変わる
- LOD0 へのお椀の適用は試して不採用（2026-10-29 ユーザー決定）
  - 516 → 276 頂点になるが、近くで見るには 1 段 512px が必要で、アトラスが木 1 種あたり約 12MB、生成が約 166ms になる
  - 段が厚いスカート状になり、枝葉ごとの区切りと中央の明るさが失われる

### stylized trees（2026-10-30。broadleaf / bush / pine / willow の LOD0 をユーザー採用）

- 参考: CGTrader「Simple Trees Pack」（広葉樹・低木・モミ・マツ・ヤナギ）と、ユーザー提供の Blender 素材（Forest の Tree01〜03 / Bush01、Leaf01 / Trunk01 テクスチャ）。モミは既存の `TreeMesh` を使い、追加は broadleaf / bush / pine / willow の 4 種
- **種類ごとに別クラス**（ユーザー要望: 使わない種類は tree shaking で落とす）。core は `generateBroadleafTreeData` / `generateBushData` / `generatePineTreeData` / `generateWillowTreeData`、three は `BroadleafTreeMesh` / `BushMesh` / `PineTreeMesh` / `WillowTreeMesh` と `generate*` / `generate*Async`。種類のモジュール同士は import しない（共通部品は `src/core/trees/stylized.ts` と `stylizedTextures.ts`）。既定値は各モジュールに置く
- Worker は kind ごとに generator と normalize を動的 import し、kind ごとの chunk にする。花の専用クラスは同じ `flowers` worker kind を使い、クラスごとに `variety` を固定する
- **LOD1〜4（2026-10-31）**:
  - LOD1 / LOD2 は同じ seed から同じ骨格（枝・ローブ・殻の位置。乱数の並びも同じ）を作り、分割数と葉の枚数だけ減らす。減らした枚数の分だけカードを大きくして覆う量を保つ。高さ合わせの倍率は LOD0 と共通。目安は LOD1 ≈ LOD0 の 50〜57%、LOD2 ≈ 17〜33%
    - broadleaf / bush: LOD1 は大小カードとも減らして大きく、LOD2 は房 4 つの大カードだけ（bush は茎もなし）
    - pine: カード 154 → 80 → 46 枚（半径 × 2.1 → 2.7 → 3.3）。LOD2 は葉に隠れる枝と枝の跡を描かない
    - willow: 殻の数・位置は LOD0 と同じで、周 × 縦の分割を 8×5 → 6×4 → 5×3。LOD2 は小枝を描かない。殻の半径の揺らぎは常に 8 個引いて乱数の並びをそろえる
  - LOD3 / LOD4 はモミと同じインポスター（`buildSixPlaneImpostor` / `buildBillboard`、`impostorFade: false`）。水平板の高さは樹冠の中ほど（broadleaf 0.55、bush 0.45、pine 0.65、willow 0.5 × 樹高）
  - インポスターの板は `upNormalCards: true`。両面描画だと裏から見た板の法線が下を向き、半分が真っ黒になった
  - 焼き込みは塗る面積で時間が決まる（元を LOD1/2 にしても 1〜2 割しか速くならない）。焼き込み込みの生成は 33〜46 ms
- **頂点数の目標**（ユーザー指定）: broadleaf 800 以下、pine 1000 以下、willow 900 以下。bush は同じ方法で削って約 450。テストで seed 1〜12 を確認している
- 共通の作り（参考 Blender 素材と同じ）:
  - 葉は大きな正方形カードに房テクスチャを丸ごと貼る。**法線はカードの向きではなく、塊（ローブ）の中心と樹冠中心から外向き**。頂点色は内側ほど暗い
  - 葉は `upNormalCards: true`（裏向き三角形を足して FrontSide）。両面描画だと裏で法線が反転して黒い斑になった
  - 葉カードの角が樹高を超えるので、生成後に全体を一様に縮めて上端を `height` に合わせる
  - 木全体の葉カード枚数を固定し、塊の大きさ（半径の 2 乗）で配分する（塊が多い seed でも頂点数が増えない）
  - 樹皮は縦に揺れる溝と細い繊維の 256×512 タイル＋法線マップ。画素ごとに sin を回すと 128 ms かかったので、溝の中心・幅を行ごとに先に求める（約 10 ms）
  - 枝の管の先は 1 点に閉じる（細い輪のまま開けると輪 1 つ分の頂点が余分。風の重みと UV は閉じる前と同じ値）
  - 幹と枝の接合: 1 本の枝は幹からそのまま続く 1 本の管にし、ほかの枝は分かれ目の少し下で幹の中から細め（幹の 6〜7 割）に生やして幹に沿って立ち上がってから外へ出す。全部の枝を同じ点から同じ太さで出すと付け根で埋まり合って段差が出た
- **broadleaf**: 頂上 1 個＋周囲 2〜4 個のローブ。幹は樹高の 36〜44% で分かれる
  - 葉テクスチャは 512² を 2×2 の区画に分け、房（7 本の小枝に葉を対生）を 1 つずつ置く。房は 1 つだけ描いて 90° ずつ回し（ときどき裏返し）貼り込む（4 回描くより速い。法線マップの xy も回す）
  - 内側は全体を貼る房 4 つの大きなカード（50 枚、半径 × 2.3、深さ 0.35〜0.8、向きのばらつき 0.35）、表面は 1 区画だけ貼る房 1 つの小さなカード（56 枚、半径 × 1.15、深さ 0.8〜1.0、ばらつき 0.4 で球面に沿わせる）。大きなカードだけにすると輪郭で板が目立った。表面のばらつきが 0.9 だと真横を向いたカードの角が球の外へ飛び出し、板の集まりに見えた（2026-10-30 調整）
  - 横のローブは頂上のローブに寄せる（距離は樹高の 0.16〜0.21）。樹冠全体が丸くまとまる
  - 既定: 高さ 6 m、葉 `#4f9a2a`、樹皮 `#8a7350`。620〜720 頂点、生成 約 20 ms
- **bush**: 平たいドーム 3〜4 個が地面に接し（周りのドームは中央から高さの 0.42〜0.52 に寄せる）、茎 5〜7 本（周 4・区間 2 分割）。葉は broadleaf と同じ大小カード（内 30 枚・半径 × 1.7・ばらつき 0.35、外 46 枚・× 0.95・深さ 0.8〜1.0・ばらつき 0.4）。地面に近いほど暗い。コライダなし
  - 既定: 高さ 1.3 m、葉 `#55a02e`、樹皮 `#6e5a40`。425〜490 頂点、生成 約 33 ms
- **pine**: オレンジの幹がゆるい S 字で高く伸び、樹冠の下に枯れ枝 2〜4 本。樹高の 45〜55% から上に枝 10〜13 本、枝先に平たい塊を 1 個（途中の小さな塊は割り当てるカードが少なく浮いて見えたのでやめた）
  - 枯れ枝（2026-10-31、参考: ユーザーのシルエット画像と CGTrader「Simple Pines Pack」）: 樹高の 28〜46%、長さ 樹高 × 0.07〜0.12、太さ 幹 × 0.2〜0.28。横へ少し垂れて出てから先が上へ反り、横にも少し曲がる。先へ向かって 0.34 倍まで細くし、先は平らに閉じる。1 点に閉じるとトゲに、同じ太さの短い円柱だと切った跡に見えた。LOD0 は周 5、LOD1 は周 4
  - 葉（2026-10-31、参考: CGTrader「Simple Pines Pack」、YouTube「Stylized Fluffy Pines Tutorial」）: 針葉テクスチャは 1 本の小枝がカードを下から上へ通り、左右互い違いの脇枝 4 本と先端に筆のような房（付け根から前へ扇状に開く）が付く。小枝は赤みのある色、針葉は先ほど明るい。放射状のスプレーを重ねた旧テクスチャは暗い球に見えた
  - カードの上は塊の中心から外へ向け、上へ 0.5 寄せる（`addFoliageLobeCards` の `outwardUp`）。カードの上を世界の上にそろえると、房の付け根が枝と関係なく下を向いた。
  - 付け根は枝に乗せる（2026-10-31）。塊に枝の折れ線 `branch`（付け根・中間・先端。描く管と同じ点）を持たせ、カードの上は折れ線の最近点からカード中心へ向かう向き＋上 0.5 にする。カード中心は「最近点 + 上 × 0.28 × カードの大きさ」（`rootOffset: 0.28`、テクスチャの小枝の付け根の位置）に置き直す。塊の中心から外向きにしただけでは付け根が宙に浮いた
  - 房を下へ向けない。上の y 成分が 0.15 未満なら世界の上をカード面へ射影した向きにする（斜め下の房がまとまりから外れて目立った）。射影が弱いときは枝の向き、次に既定の上を使う。カード法線の |y| は 0.7 以下に抑える（水平に寝たカードが枝の高さで暗い板に見えた）。テクスチャの主の小枝は傾けずカードの縦軸に沿わせる塊は横 1.45・縦 0.62 倍の平たい形。カード 154 枚、塊の半径 × 2.1、深さ 0.55〜0.95、ばらつき 0.4
  - 既定: 高さ 9 m、葉 `#3f8a4c`、樹皮 `#b8653a`。LOD0 は seed 1〜40 で最大 996 頂点
- **willow**（参考: YouTube「Stylized Willow Tree Tutorial」の Leaf_E と釣り鐘形の葉メッシュ、ユーザー提供の参考画像）:
  - 幹は太く（樹高 × 0.075）、傾き（樹高の 5〜12%）と直交方向の曲がり（6〜10%）でぐねっと曲げる。分かれ目は樹高の 22〜34%
  - 主枝 3〜4 本は幹の傾きの向きとその反対側の **2 方向にまとめる**（ばらばらにしない。ユーザー指定）。斜め上へ伸びて外へ弓なりに倒れる。主枝ごとに小枝 1〜2 本
  - 葉は **釣り鐘形の殻**（少し平たい半球＋裾が少し広がる筒、底は開く。周 8 × 5 行 = 45 頂点）。主枝の先 → 小枝の先 → 主枝の途中の順に置き、樹皮の残りから 900 頂点に収まる数だけ置く。裾は樹高の 1〜4 割の高さ
  - テクスチャ（256²、横は繰り返し・縦は 1 回）: 尖った葉を左右に開いた「へ」の字に付けて縦に連ねた垂れ枝 15 本。長さ・太さはばらばらで、下端がぎざぎざになる。殻の周りに巻くので左右の端はつなげて描く。巻く回数は葉の縦横比がそろうよう殻の大きさから決める
  - 法線は殻の中心と樹冠中心から外向き（動画の球からの法線転写に相当）。裾ほど暗い
  - 不採用: 枝に沿って垂れ枝の帯を付ける方式（付け根の区画・「く」の字の折り・縦に繰り返すテクスチャまで試した）。差分は `.superpowers/sdd/2026-10-24-vegetation/willow-ribbon-strands.patch`
  - 既定: 高さ 7 m、葉 `#6cad3a`、樹皮 `#6f6a45`。690〜900 頂点、生成 20〜35 ms

### stylized なモミ fir（2026-10-31 ユーザー正式採用。旧 `tree`〈TreeMesh / generateTreeData〉は削除。旧 tree の節は経緯として残す）

- 名前はユーザー指定で専用のモミ: `FirTreeMesh` / `generateFirTree(Async)` / `generateFirTreeData`、kind `'fir-tree'`。`TreeMesh` は一般的すぎるので入れ替えない。旧 `TreeMesh` の three 層は `src/three/trees/tree.ts` へ改名
- 参考（葉だけ。幹は真似しない）: Sketchfab「Stylized Fir」（NianaRona）、「Fir Tree Stylized」（AnnaBelle Fibonacci）。枝と幹の色は「Fir tree stylized」（Chenchanchong）
- 既定値: 樹高 6 m、葉 `#4b6c56`（彩度を落とした緑）、幹 `#9a9183`（灰茶。赤みは不可）、枝（羽根テクスチャの中軸・小枝）`#5c5446`（葉になじむ暗い灰茶。明るいと浮いた）
- **枝の配置**: 高さの不揃いな段（輪生）12〜14 段、1 段 4〜7 本＋隙間を埋める短い枝。段ごとに向き・本数・長さを偏らせ、y 軸で回すと見え方が変わる。付け根は樹高の 28〜88%（一番下の葉は地面から約 0.8 m。根元の幹は見える）。枝の長さは下ほど長いが、樹高に対して 0.125〜0.4 倍
- **1 本の枝**: 中心線は幹からやや下向きに出て先でやや上へ反る（`- dip·t + lift·t²`）。葉は枝を稜線にした左右 2 枚の帯で、両側へ斜め下に垂らす（枝の周りに葉が付く）。帯には羽根テクスチャの左右の半分を貼る（u = 0.5 が枝）
  - テクスチャはいちばん長い枝 1 本分。短い枝は先端側だけを同じ縮尺で貼る（枝ごとに全長へ貼ると針葉の太さが最大 3 倍違った）。短い枝は帯の幅を (長さ比)^0.35 倍に狭める（同じ幅だと上の段が平たい皿に見えた）
  - 小枝の長さは枝の途中でほぼ一定で、先端の 3 割だけ細る（実物のモミ・stylized なモミとも。付け根側ほど長いのは不採用）。枝先は頂芽＋側芽 2 本の三叉になるよう先端の小枝を中軸に沿わせる
- **羽根テクスチャ**（512×1024、色変更は針葉の画素だけ塗り直す `colorizesTexture`）: 中軸から左右互い違いに小枝 13 本ずつ、小枝の両側に針葉。針葉は旧 `tree` の小枝テクスチャと同じ描き方（付け根から前へ反る 2 次曲線、付け根が太く先 0.32 倍へ細る、付け根が暗く前半で明るくなる）。小枝の付け根では約 70°、先ほど約 15° で前を向く。針葉の縦横比は 5.5 以上（短い針葉も細くする）
  - 不採用: 先の丸いカプセル形・オーバル形の針葉、針葉の先を白く明るくする塗り、縁を暗くする陰影（葉がシートのようにつぶれた）
- **頂点数**（ユーザー指定 LOD0 800 未満。800 / 600 / 500 の 3 案を比べて 800 を採用）: LOD0 791（幹 6 角 50 + 枝 58 本 × 4 断面 × 3 頂点 + 頂上の傘 4 本。傘は付け根の頂点を共有）、LOD1 436（幹 5 角、枝 40 本 × 3 断面）、LOD2 207（幹 4 角、枝 25 本 × 2 断面）。比率は pine に合わせた（0.55 / 0.26 倍）。本数の上限を超えた分は隙間埋めの枝から、次に主な枝を全体から等間隔に間引く（短い枝から消すと上の段が抜けた）。減らした分は帯を広げる
- LOD3 / LOD4 の水平板は旧 `tree` と同じく一番下の葉の近く（LOD0 の葉の最低点 + 樹高の 3%）
- 生成時間: 羽根テクスチャ約 15〜20 ms（距離を 2 乗で比べる・正規化済みの法線を直接書く等で 60 ms から短縮）、樹皮は他の木の半分の 128×256（幹の大半が葉に隠れる）。三層の生成＋焼き込みは中央値 50 ms 未満

### stylized な竹 bamboo（2026-11-02、LOD0〜4）

- 参考: [Fab の Stylized Bamboo](https://www.fab.com/listings/80c0f4c1-5c6b-4e80-8c3b-521f4080288a?lang=de)（ユーザー指定）。1 本の細いまっすぐな稈、下半分近くは枝がなく、下部約44%は裸幹とし、その上の枝が付く節ごとに近接した2本の枝を出す。主枝は低く太く、添え枝は少し高く細くし、基準方位の左右へ約0.20 / 0.24 radずらす。節が進むたび左右順を反転する。ペア中心はseedで決めた初期角から始め、各上部節で `π + jitter` を加算する（jitterはseed固定の±0.26 rad）。隣接節のペアはおおむね反対向きになり、角度差は稈上方へ累積する。枝に細長く尖った葉が複数付き、樹冠は空気感のある円錐形。稈は上で細くなり、節には一本の控えめな隆起リングを置き、稈の断面で段を読ませる
- API: `BambooTreeMesh` / `generateBambooTree(Async)` / `generateBambooTreeData`、Worker kind `'bamboo-tree'`。既定樹高 8 m、稈・葉は `barkColor` / `leafColor`。コライダは稈
- 現行 LOD0 は節を持つ緑の稈、節から出る外向きの枝、枝に沿う葉房カードで構成する。葉の白灰色アルファテクスチャは 512 px の四分割アトラスで、各タイルに曲がった細枝と 11〜12 枚の長い披針形の葉を描く。各 spray は1枚のカードで複数葉を表し、UV rootを親枝中心線（mesh化した大きな二次枝ではその先端）へ一致させる。枝ペア、枝沿いのspray attachment、seed付きの左右yawで樹冠幅を作る。sprayの小枝は付け根と先端を保って弧を弱め、カード軸と葉の向きは変えない。mesh化する大きな二次枝も付け根と先端を保ち、中心線を直線的に伸ばす。カード軸は従来の枝接線に沿わせる。短いtwig・petioleはテクスチャで表し、円形接合diskや丸い終端capを描かず、幹や葉身へ線を重ねて根元を接続する。葉は枝の局所接線に沿って左右交互に付き、先端へ向かう接線成分を増す。葉色は枝元の暗い成熟色から枝先の明るい黄緑へ葉単位で補間する。sprayは太い枝に8〜11箇所、細い枝にその半数程度。カードの半寸法は0.60 m、先端葉は約0.37〜0.54 m、長さ対幅は約5.5〜9:1。カードは垂直より水平寄りに傾け、幾何法線を上向きから約25〜40°に保つ。終端leaderと最上位node pairの枝は残し、両者にはsprayを付けず、頂端を葉なしにする。
- 1節2枝を基本とし、各節の太い主枝と高めの細い添え枝を近接して出す。節が進むたびペア中心を `π + jitter` ずつseedで累積回転する（jitter ±0.26 rad）。左右の枝順は交互に反転する。葉色の既定は `#70a94b`、稈は `#477f48`、コライダは稈の上下を閉じる。
- 稈断面は6角、根元は地表付近で最大約12%太くなり、高さの約10%で基準半径へ戻る。上半分約4 mにわたり徐々に細まり、尖った頂端へ収束する。元の節列は約0.43〜0.56 m間隔のまま保ち、下部約44%を裸幹とする。節profileは1 axial ring/節で、節間に等間隔profileを追加しない。節頂点だけ淡いlime tintで明るくし、通常の稈頂点にはshadeに対して均一なRGB `[1.9, 1.9, 0.88]` を乗算して明るい緑にする。32×128の反復bark textureは白い節間、淡いlime中心、細い暗olive縁を持つ。物理的な節より下側の縁は白へ約15%寄せて少し明るくし、グラデーション強度は保つ。上側の縁は白へ約55%寄せ、internode中央までより長く緩やかに明るくする。node中心pixelは両側で同じ色にし、texture wrapの継ぎ目も白で合わせる。texture色はV方向だけで変化させ、ground、basal flare、leader sections のV UVは実際のnode ringをanchorに連続補間・外挿し、非node位置でbandパターンをリセットしない。
- LOD1は節・幹・枝対の骨格を保ち、spray数をLOD0の約71%に減らす。LOD2は稈profileを5角相当にし、二次枝を交互に間引いてspray数を減らす。LOD3は共有6面縦板＋水平板、LOD4はカメラ向き縦板＋水平板のstylized impostorをLOD0から焼く。デモではLOD selectorとcompare表示を有効にする。
- seed 1 / 高さ8 m の頂点数・三角数は LOD0 735/599（bark 287/375、leaf 448/224、112 cards）、LOD1 603/533（bark 287/375、leaf 316/158、79 cards）、LOD2 412/392（bark 232/302、leaf 180/90、45 cards）、LOD3 28/14、LOD4 8/4。LOD0は頂点数900未満を保つ。
- 2026-11-21: 葉の量（葉房カードの枚数）を全 LOD で 0.8 倍に間引いた（`bambooLeafAmount`、ユーザー指示）。LOD1/2 の比率はその上に掛ける

### Bamboo Shoot（2026-11-02、LOD0〜4 implementation）

- 竹の成木とは別種の young shoot を生成する。CGTrader bamboo-shoots 3D viewer（2/8）、自然な竹の子の写真、ユーザー提供thumbnailを参照し、下部が比較的まっすぐな細い円錐形、desaturated reddish gray-brown の保護 sheaths、先端の小さな緑の spear leaves を表現する。既定 sheathColor は `0x806c64`
- 既定高さは 0.3 m。地表から中ほどまではほぼ同じ幅を保ち、上半分で絞る。profile半径はgroundで最大で以降単調に減る。base radiusはheightに比例させずseedだけで0.064〜0.068 mに決める。seed 1では内部base radiusが0.06718 m、rimとbud込み全mesh最大XZ距離が約0.07558 m。高さ0.3 / 0.6 / 1.5 mのいずれも同じXZ寸法で、ground baseは成熟竹のbase radius上限0.075 m以内。leanもseedによる固定長0.018〜0.026 mとするため、同seedなら高さを変えてもXZ寸法は一定
- coreとcontinuous inner skinは5枚の全周sheath panelに完全に隠れるためLOD0〜2のmeshから省き、LOD0のbase radius profileはouter sheathsとgreen upper skinの位置決めに使う。5枚のouter layerを順に重ねる。最外sheathは地中から伸ばし、内側4枚は前段までの全ての上縁のうち最も高い境界から自分の上縁までの露出領域を生成する。内側panelはそのcovering boundaryより `0.014 × height` 下へ延ばし、斜め上から見たときも継ぎ目から内側を覗けないようにする。内側layerの下縁は外側rimより内側に保ち、素材は両面描画する。visible panelsは各々の基準profileより外側へ離し、近接した面によるdepth-bufferのちらつきを防ぐ。六角形の面距離を反映した周方向サンプルと境界交差角を使い、隠れたシートが表面を突き抜けるpatchを作らない。theta依存の共通境界式 `mean + amplitude * cos(theta - phase)` のphaseは層ごとに `π + seeded jitter` 進み、上縁の傾斜が右上がり・左上がりを交互に示す。LOD0のmeshは `[0, 0.68, 1]` の3 axial rows、hex faceに沿う12 base samples＋境界交差samplesで作る。LOD1は `[0, 0.5, 1]` の3 rowsと6 base samples、LOD2は2 rowsと6 base samplesに減らす。LOD0のgreen upper skinは3 axial rows、apex sleeveは4 profile rowsに減らしてLOD0全体を400 vertices未満に保つ。上縁の外向きridgeは共通で `0.018 × baseRadius`、各panelのprogressに応じた追加flareはlower edgeで0から始まり最後の3分の1で滑らかに増えて、upper rimで `0.035 × baseRadius` に達する。これにより前段rimが次のinner panelより外へ出て奥行きを読みやすくする。overlap textureは幅広く弱いcontact shadingと控えめな繊維色で、輪郭状の暗線/明線を描かない。各上縁の高い端に緑の小budを付ける
- apex foliageは先端にかぶせて上へ伸びる6-sided sleeveへ、不規則な葉のalpha silhouetteをRGBA textureで描き、独立した三角形leaf meshは作らない。sleeve長は `min(0.16 m, height * 0.28)`、根は全長の3分の1だけ稈に埋める（残り3分の2が先端から出る）。側budは長さ0.024〜0.038 m、横幅は旧幅の3倍とし、根を最大8 mm内側へ埋めて接続する。稈上端、側bud、alpha sleeveは同じ黄緑のvertex tintを使い、葉のtexture shadingは白に近づけてalpha sleeveの緑も側budに合わせる。brown sheathから上端へ自然に移行する。alphaTestは0.42、sprout textureは256×256。Sheath textureとvertex tintは、各panelの下部をpale gray-beige、中間をwarm tan、上縁を深いbrownへ滑らかに変える。繊維は控えめに保ち、rimを縁取る硬いdark/light lineは描かない。鞘はdesaturated reddish gray-brown、先端のbudと葉は明るいgreen。共通の `0.018 × baseRadius` ridgeに加え、露出rimは最後のprogress 3分の1で外向きflareを滑らかに増やして `0.035 × baseRadius` に達する。覆われる下部の入れ子は保ち、各rimを次のinner panelより外へ少し出す
- seed 1 / 高さ0.3 m のLOD0は398 vertices / 476 triangles（core / inner skin 0、5 overlapped sheath layers 356 triangles、green top skin and buds 90、alpha foliage sleeve 30）。高さ0.3 m、seed 1〜40のcount sweepでは全seedが398 vertices。全LODで共有する8-sided cylindrical colliderは地中0.1 mからshoot body topまで伸ばし、seedで決まる一定のbase radiusを使う
- LOD1はcore/inner skinを含めず、全5 sheath tierとbudsを保つ。sheath progress rowsを3、周方向base samplesを12から6、境界探索を128から64へ減らす。LOD2もcore/inner skinを含めず、交互に並ぶ3つのsheath tierとbuds、間引いたgreen-skin rows、2段のsheath rows、6方向のbase samples、32回の境界探索で構成する
- LOD3はLOD0から焼く共有6面縦カードのみ（小さく細いshootに水平トップカードを追加すると側面に浮いた線が出るため省く）。各tileの上端UVを10 texels内側へcropし、カード上端を6 mm下げてterminal alpha pixelsがdotted stripにならないようにする。LOD4は縦ビルボード＋水平カード。両方とも共有impostor part/material生成を使い、demoではLOD selectorとcompare viewを有効にする
- API: `BambooShootMesh` / `generateBambooShoot(Async)` / `generateBambooShootData`、Worker kind `'bamboo-shoot'`。色は `coreColor` / `sheathColor`
- seed 1 / 高さ0.3 mのLOD mesh countはLOD0 398v/476t、LOD1 314v/400t、LOD2 95v/108t、LOD3 24v/12t、LOD4 8v/4t。LOD0〜2はそれぞれ異なるmeshで、core/inner skinはouter sheathsに隠れるため省略。LOD1は全sheath tier、LOD2は交互の3-tier silhouetteを持つcoarser mesh。LOD3/4はLOD0から焼くshared six-plane / billboard impostors
- 全LODで共有するclosed 8-sided cylindrical colliderは28 vertices / 32 triangles。下端はgroundより0.1 m下、上端はshoot body top。radiusはseedで決まるbase radiusで、高さやLODに比例して変えない。mesh bounds radiusはLOD0のXZ輪郭から算出し、同seed・高さ0.3 mでは約0.07791 m。bounds heightはapex sleeve extensionを含む0.356 m

### rock（2026-10-27 時点。ユーザー評価「とても良い」）

- 形: 楕円体の表面にばらつかせた点群の **凸包 = 不規則な多面体**
  - ときどき大きな凹み（scoop）を付ける
  - 鋭すぎる角は出さない（頂点の錐角・二面角・三角形の最小角をテストで保証）
  - `weathering`（既定 0.25）で角の削れ具合を調整する
- 埋まり方: 全体高の約 0.39〜0.45 を地中に沈める（`burial`）。メッシュの底は穴が開いていてよく、コライダは閉じる
- LOD0 の面取り: 多面体の各面を内側にずらし、辺には帯、頂点には角パッチを張る
- LOD0 の法線（2026-10-28 修正）: **面単位の重み付け法線**にする
  - 平らな面の頂点は、その面の法線をそのまま持つ
  - 面取りの帯と角パッチは、隣り合う面の法線の間を補間するだけにする
  - 以前の折り目付き平滑法線（35°）は帯の法線が面の頂点に混ざり、大きな三角形の上に明暗の三角形・ギザギザが出た
  - 三角形の向きは、意図した法線に合わせて 1 枚ずつそろえる。角パッチだけは隣と矛盾しない向きにする
- 色: アルベドは明るいグレーにする
  - 暗さはテクスチャに入れず、シェーディングで出す
  - 主要な稜線だけ、テクスチャで柔らかく明るくする
  - 細く先細りで枝分かれするひび割れの溝を 2〜4 本入れる
  - テクスチャは 512²（seed ごとにキャッシュ）。2026-10-30、ユーザー判断で変更: 1 アセット 8 MB → 2 MB。見た目の差は近距離でひびの縁がわずかに柔らかくなる程度
  - pebbles と共通の石テクスチャ
- LOD0 頂点数: 上限 260（seed 1〜5 で 137〜165 程度）
- seed は内部で salt をかけている（既定の seed 1 が見栄えの良い形になるように）
- LOD の構成（2026-10-28 ユーザー指定）
  - LOD1: 地上の大きな面だけを中心分割し、頂点数を LOD0（重複削除後）の約半分（45〜55%）にする
  - LOD2: 凸包の点を貪欲に間引いた約 22 三角形
  - LOD3: さらに間引いた約 16 三角形。15 以下では真上・真横の輪郭一致（IoU ≥ 0.75）を守れない
  - seed 1 の例: 205 / 116、50 / 59、22 / 42、16 / 36、4 / 8（三角形 / 頂点）
- UV: LOD1〜3 も LOD0 と同じ球面投影の中心と U オフセットを使う。ひびの位置を全 LOD でそろえるため
- 重複頂点: 位置・法線・UV・色などの全属性がビット単位で一致する頂点だけを最後にまとめる
  - LOD0 が 8〜25% 減る
  - 折り目の分割とテクスチャ継ぎ目の複製は残す
- LOD3 の陰影は 35° の折り目分割のままにする（2026-10-28 ユーザー決定）
  - 平滑法線（約 13 頂点）と 60° 分割（約 25 頂点）を同じカメラで比較した
  - どちらも LOD0 / LOD2 と明暗の付き方がずれるため却下した
- `closeBottom`（既定 false）
  - true のときは、地中側も簡略化せず完成した形にする
    - 下側の稜線点、地中の大きな面の分割、底面を残す
    - LOD の間引きも全周で評価する
  - 全 LOD が閉じたメッシュになる
  - false の出力は以前とバイト単位で同じ

### 苔 moss（2026-10-29。rock / pebbles）

- オプション: `moss`（0〜1、既定 0）、`mossColor`（既定 `0x7cb83a`）。0 の出力は以前とバイト単位で同じ
- 参考画像（ユーザー提供）: `.superpowers/sdd/2026-10-24-vegetation/moss-ref/`
  - 塗ったような苔
  - くぼみや接地部にたまる
  - 稜線は石のまま
  - 縁は点々に崩れる
- rock: カラーテクスチャに焼く。範囲はテクセルごとの 3D 位置と法線から計算する
  - UV 空間のノイズは使わない。格子が四角く見え、極で歪むため
  - 苔が付く: 上向きの面、接地部の揺らぐ帯、上面のくぼみ
  - 苔が付かない: 凸の稜線、地中、閉じた底面
  - 見た目: 暗い地に明るい斑の 2 トーン。縁は舌状の垂れと点々
  - 調整値は `rockTexture.ts` の `MOSS_COVERAGE` / `MOSS_TONE`。ブラウザで見ながら決めた
- pebbles: 頂点色で上側だけに付ける。低ポリの球面 UV ではテクスチャが筋状に伸びるため
- Codex の 3 案は却下した
  - 四角いブロックの迷彩
  - 側面に偏る
  - 紙やすり状の細かい斑点

### 生成の速度と Worker（2026-10-29）

- テクスチャ生成を、出力を 1 ビットも変えずに高速化した
  - 新しい岩: node で約 1 秒から約 300 ms
  - バイト一致は `tests/core/rockTextureGolden.test.ts` が保証する
- 非同期 API を追加した: `generateTreeAsync` / `generateRockAsync` / `generatePebblesAsync`
  - 生成・着色・LOD4 の焼き込みを、最大 4 本のモジュール Worker で行う
  - 同じ kind と seed は同じ Worker に回し、テクスチャのキャッシュを活かす
  - Worker がない環境では同期処理で代わりに実行する
  - 同期 API は変更していない。結果はバイト単位で同じ
- デモ: 種類の切り替えで画面が止まる時間は、約 1.4 秒から約 60 ms になった

- インポスター焼き込みの高速化（2026-10-31、出力は HEAD とバイト一致）: 各行で三角形が掛かる x 範囲を重心座標の 1 次式から求めて外の画素を飛ばす（1 画素広めに取り、画素ごとの判定は従来の式のまま）。視線ごとに三角形を手前から奥へ並べて塗り、奥の画素を深度テストで先に弾く。モミ 16 → 12 ms、broadleaf 29 → 20 ms
- 未解決: 焼き込みはテクスチャの繰り返し（wrap / wrapS / wrapT）を無視して UV を 0〜1 に切り詰める。willow の葉の殻（周に 2〜4 回巻く）と岩（横に繰り返す）で影響する。直すと岩のインポスターが約 2% 変わるので、ユーザー判断待ち

### デモの UI（2026-10-29 ユーザー指定）

- view に効く項目だけを表示する
  - `LOD`（旧 single LOD）は single のときだけ
  - `scatter count` と `seed variants` は scatter のときだけ
- turntable は削除した
- wireframe はテクスチャなしの `MeshNormalMaterial`（wireframe）に差し替えて表示する
- 値や view を変えても、カメラは動かさない
  - パネル最下部の `camera reset` で、正面（x = 0）から全体が収まる距離に置く

### 公開と git

- npm: パッケージ名 `vegetation`、MIT、最初の本公開は 0.1.0
  - 名前を確保するため、2026-10-29 に `0.0.1`（中身なし）をユーザーが公開した
  - `prepublishOnly` は型チェックとビルドだけにする。tree の時間計測テストが環境によって落ちるため
- コミットのメールアドレスは GitHub の noreply `212837+yomotsu@users.noreply.github.com`
  - `admin@yomotsu.net` は push が GH007 で拒否された
  - 2026-10-29 に全履歴を書き換えたので、それ以前の短い SHA は無効

### grass（2026-10-29 ユーザー承認）

- 見た目の参考は terrain-gen の walkthrough の草（カード方式。`demo/js/common/grass/grass-mode-card.js`）
  - 比較は http://127.0.0.1:5174/walkthrough.html で行う。preview.html は重いので使わない
- 1 アセット = カード 1 枚（4 頂点・2 三角）。交差させない
  - 向きのばらつきは、scatter するときのランダムな回転に任せる
- LOD0〜LOD4 はすべて同じカードと同じテクスチャを使う。インポスターは焼かない
  - 遠くでの解像度はミップマップに任せる。LOD ごとにテクスチャを作り分けない
- テクスチャはランタイム生成（256 px）。seed ごとに刃 14 本の配置が変わる
  - 刃は 2 本の二次曲線。根元 ×0.45 → 先端 ×1 の陰影と、刃ごとの明るさのゆらぎ（0.78〜1）を付ける
  - 陰影は平均が 1 になるように補正し、平均すると指定した色になる
  - 刃ごとの向きを法線マップに焼く（NORMAL_SPREAD 0.9）。メッシュの法線は上向き
- 色は `bladeColor`（既定 `#4b942b`、terrain-gen と同じ）。変えるとテクスチャだけ作り直す
  - デモのプリセットは green `#4b942b` / dry yellow `#b8a64a` / autumn `#a86a2c`
- 裏面は表と同じ上向き法線で描く。`DoubleSide` だと裏面の法線が下を向いて暗くなるため、裏向きの三角を足して `FrontSide` で描く
- コライダなし
- オプション: `seed` / `height`（既定 0.45、デモでは 0.3〜0.6） / `width`（既定は高さ × 1.125） / `bladeColor`

### flowers（2026-10-29 ユーザー承認「理想に近くなった」）

- 参考は terrain-gen `assets/vegetation/Flowers01_*`（allium）と `Flowers02_*`（daisy）。`variety: 'allium' | 'daisy'`
- 比較ページ `demo/_ref/flowers.html`（git 管理外）: 参考と自作を LOD・視点・seed を変えて並べる
- パーツは `petal`（花）と `stem`（茎と葉）。`petalColor` / `stemColor` はテクスチャだけ作り直す。`centerColor` は生成時に焼く
  - 既定色: allium 花 `#8b5fbf`（紫、2026-10-30 ユーザー指定。以前は白 `#f1efe8`）芯 `#5c3d7a`、daisy 花 `#f1efe8` 芯 `#c99d2b`、茎 `#2f6f1e`（2026-12-01 更新。Valley のオックスアイデイジーを参考）
- 1 株 = 交差した縦の茎カード 2 枚 ＋ 花。allium は交差した花房カード 2 枚、daisy は上向きの花カード 1 枚
- 法線はすべて上向き。裏面は `upNormalCards` で表と同じ法線のまま描く（grass と共通）
- 参考の実測に合わせた値
  - 茎の太さ約 9 mm。daisy の葉は細めにし、縁に浅い鋸歯を付ける。葉は一度持ち上がってから垂れる
  - 茎の曲がり: 上端のずれは高さの 8〜27%（daisy 11〜35%）、曲がりは高さの割合の 2.4 乗（根元はまっすぐで上ほど曲がる）。段も上に寄せる
  - daisy: 花カードの一辺 0.16 m（花の直径約 0.14 m）、細い舌状花 20 枚、花芯は直径の約 1/4。四隅を中心より持ち上げたお椀形（深さは一辺の 20%）、傾き 15〜35°
  - allium: 花房は幅約 11 cm、中心を茎の先から 3.5 cm 上に置く。茎の高さの既定 0.37 m
- 陰影はライティングだけに頼らず、テクスチャにも描き込む
  - 花びら: 根元が暗く先が明るい。縁と中央の筋を暗く。allium は奥の小花ほど暗い
  - 茎: 中央が明るく両端が暗い円柱の陰影、根元ほど暗い。葉は根元から先へ明るく
- テクスチャは参考のアトラス（256×256 を 1 枚）の画素数を超えない。花 128×128、茎 128×256
- 頂点数: daisy LOD0 150、allium LOD0 144（参考 120。茎を 3 分割にして曲がりをなめらかにしたため。三角形は参考と同じ 96）
- **allium の LOD0〜4（2026-10-29 確定）**: LOD0/1/2 は全株を共有 `plantCard` テクスチャで描く交差縦カード 2 枚（1 株 12/8/4 tris、カードの分割数は 3/2/1）。6 株時の三角形数は 72/48/24/4/2。花房カードは 0.24 m、中心は茎先から 0.035 m 上。共有テクスチャは幅 128 px、可変高（既定の seed 1 / 6 株では 128×359 px、約 180 KB）。花房は元テクスチャと同じ 128 px、茎は縦方向の密度（256 px）を保ち、横方向は約 16 px に縮める（幅 512 px にしても花房の細部は増えず、メモリだけ 4 倍になるため）。`petal` / `stem` の色キーは保持し、どちらの変更でも `plantCard` と LOD3/4 インポスターを再生成する。LOD0〜2 は固定三角形数の中で茎の曲がりと花房位置を保つため、花房へつながる上部にわずかなせん断が残る。LOD3 は LOD0 から焼く交差カード 2 枚（2 タイル、4 tris、`upNormalCards: true`）、LOD4 はカメラを向く縦カード 1 枚（1 タイル、2 tris）。どちらも上面カードと impostor fade は使わない
- **daisy の LOD3/4**: LOD3 は LOD0 焼きの交差縦カード 2 枚＋上面カード、LOD4 はカメラ向き縦カード＋上面カード。上面は平均 `placement.height` に置き、その高さ以上にある LOD0 の足跡を使う。両 LOD とも全カードを常時描画する
- **tulip の LOD1〜4**: LOD1/2 は幅 128 px の共有 `plantCard` に花・茎・葉を合成した交差縦カード 2 枚で（葉は片側 1 枚だけ描き、交差 2 枚で LOD0 と同じ 2 枚にする）、茎カーブを 2/1 区間で追う。花の実寸を保ち、茎テクスチャの縦密度は 256 px のままにする。花色・茎色の変更で `plantCard` も再生成する。LOD3 は LOD0 焼きの交差縦カード 2 枚、LOD4 はカメラ向き縦カード 1 枚。上面と impostor fade は使わない
- **全花の裏面**: LOD0〜4 の上向き法線カードは逆向きの三角形も持ち、`FrontSide` で描く。上面カードやカメラ向きカードを分割する経路と demo scatter でも同じ処理を行い、impostor fade のシェーダーコールバックを複製後のマテリアルに引き継ぐ
- `count` は 1〜6

### tulip（2026-10-29 ユーザー正式採用）

- 参考アセットなし。`variety: 'tulip'`、コードは `src/core/flowers/tulip.ts`
- 2026-10-29 に lupine / yarrow / tulip を試作し、tulip だけ採用。lupine と yarrow は廃棄（コードも削除）
- 1 株 = 交差した茎カード 2 枚（同じ曲線に沿わせる。直線の茎を重ねると 2 本に見える）＋ 花びらカード 3 枚 ＋ 根元の葉 2 枚
- 花は高さ 6 cm の卵形のカップ: 花びらカードは 3 段。付け根にも幅を持たせ、高さの 40% で最も外へ張り出し、口へすぼめる（ユーザー指定「下部をふっくら」）
- 茎はほぼまっすぐ（上端のずれは高さの 3〜10%）
- 既定: 高さ 0.36 m、4 株（LOD0 144 頂点）、花びら `#d8322a`。`centerColor` は使わない
- デモのプリセット: red / yellow `#f2c230` / pink `#ef7fa8` / white `#f4f1ea` / orange `#f07a28`

### poppy / bluebell / calla / primrose（2026-10-29 ユーザー採用）

- 参考: Sketchfab「Stylized Low Poly Flowers Pack 01 / Vol-8」のサムネイル（`.superpowers/sdd/2026-10-24-vegetation/flowers-ref/`）。どの花も地際に葉を広げる
- 5 種を試作し、cushion（花のクッション）は廃棄。コードは種類ごとに `src/core/flowers/<名前>.ts`
- 共通の決まり（試作で見つかった不具合から）
  - 交差させた茎カードは同じ段数・同じ曲線に沿わせる。直線の茎を重ねない
  - 花・つぼみ・釣り鐘は、実際に描かれる茎（段のあいだは直線）の先・上に付ける。曲線上の点に付けると、茎から浮いたりはみ出したりする
  - 葉の UV は葉の絵の位置から求め、絵の根元を茎の根元に合わせる。ひし形のカードは絵の幅の 2 倍に広げ、絵が縁で切れないようにする。葉の絵はテクスチャ内で縦 1 列に並べ、隣の葉を拾わないようにする
  - 位置と属性がまったく同じ頂点は LOD0〜2 で 1 つにまとめる（`weldIdenticalVertices`）。まっすぐなカードは 1 段にする
- poppy: 4 弁のお椀形の花を茎の先に置く。一部の株は、曲がった茎の先から垂れる緑のつぼみ（茎のパーツ）。根元に切れ込みのある葉のロゼット。花芯 `#1e1a18`
- bluebell: 先が杖のように曲がる茎に、下向きの釣り鐘 5 つ。花柄は釣り鐘のカードの上側に描き、色は `centerColor`（既定は茎と同じ `#2f6f1e`）。最後の釣り鐘は茎の先端に付く
- calla: 実物のオランダカイウに合わせる。苞は筒から上へ広がるラッパ形で、背の先は尖って後ろへ反り、前の口は外へ反る。黄色い肉穂。葉は葉柄なしで根元から直接立ち上がり、中ほどで最も広く先が尖る。左右の縁を茎の側へ寄せて茎を包むように丸める。花の長さ 11 cm、葉の長さ約 27 cm・幅約 10 cm
- primrose: 地面に張り付く葉のロゼット。花房は中心を下げたお椀形（LOD0 のみ）で、傾きは約 24°。茎のテクスチャは根元の 1 本から 5 本の花柄が扇形に分かれ、花房の縁まで届く
- LOD0 の頂点数（既定の株数）: poppy 126 / bluebell 162 / calla 132 / primrose 148
- **bluebell の LOD（2026-10-30 ユーザー採用）**: LOD0 は花柄と釣り鐘を 6 頂点・6 三角形の立体 1 つにする。茎の付け根 1 点から花柄が広がり、釣り鐘の肩 2 点（萼の緑）を経て 3 点の口へ開く（高さ 3.4 cm・口の半径 1.1 cm）。釣り鐘は 4 つで、疎に見えないよう茎の先端寄り（進み 0.76 / 0.84 / 0.92 / 1）に詰める。減らした 1 つ分の頂点で茎を 4 区間にし、段は曲がる上部へ寄せる（2〜3 区間では折れて見えた）。葉は 3 枚。LOD1/2 は 2 枚の帯を LOD0 と同じ茎の弧に沿って曲げる: 1 枚は茎の傾く面の中で接線に直交する向き、もう 1 枚はその面に直交する水平の向きに幅を取り、どちらも茎を帯の中央にまっすぐ描く（正面と横を別の絵にすると斜めから茎が 2 本に見えた）。釣り鐘は帯の座標で真下へ垂らして描く。共有テクスチャは 256×256 px（帯 2 枚分のタイル、LOD1/2 で共有）、帯の幅 0.12 m、茎の太さ 8 mm（以前の 2/3）。帯の段は LOD1 が 3 区間、LOD2 が 2 区間で、葉は LOD1 が 3 枚のクワッド、LOD2 が低ポリの扇。LOD3 は LOD0 を焼いた交差縦カード 2 枚、LOD4 はカメラを向く縦カード 1 枚だけ（上面カードなし）で、切り替えなし。既定 3 株の LOD0〜4 は頂点 168 / 84 / 60 / 12 / 4、三角形 138 / 54 / 39 / 8 / 2。これで花の LOD3/4 は全種類が切り替えなしになった
- **poppy / calla / primrose の追加 LOD（2026-10-30）**: poppy LOD1/2 は LOD0 と同じ花のカップを保ち、茎カードを交差 2 枚/1 枚にする。LOD3 は交差縦 2 枚＋花の高さの水平カード、LOD4 はカメラ向き縦 1 枚＋同じ高さの水平カードを常時描く。縦カードには LOD0 の葉も焼き、下部に葉が出る（2026-10-30 ユーザー指定）。上面カードだけ、生成器が記録した葉三角形の index 範囲を除いて焼く（ビューの `excludesBakeRanges: true`）。縦カードは植物 bounds の高さ・半径を使う。calla LOD1/2 は LOD0 の 3 枚の葉をカード面ごとに投影した共有 128×397 px テクスチャを使い、幅 0.38 m の交差カードへ焼く（茎と葉 256 px、花 141 px）。LOD1 は細い直線の茎カードを 1 区間で追加し、LOD2 は省く。花は幅 0.10 m・長さ 0.11 m の別クワッドに分けて寸法と位置を保つ。5 seed の平均では、LOD0→LOD1/2 の葉幅が正面 / 45° / 側面で 0.214→0.255 / 0.203→0.188 / 0.171→0.208 m、葉の高さが 0.226→0.222 / 0.227→0.225 / 0.227→0.225 m（幅・到達距離の差は最大 23% 未満）。既定 count 3 の三角形数は LOD0〜4 で 93 / 36 / 24 / 4 / 2。primrose LOD2/3 は真上から焼いた共有テクスチャを載せる単一・片面ドーム（LOD2 を細かく、LOD3 を粗く）とし、全三角形の幾何法線は上向きにする。LOD4 は縦・上面カードを常時描く。これらの花カードは impostor fade を使わない。

### デモの草原（2026-10-29 ユーザー承認）

- 草の scatter は専用の処理（`demo/grassScatter.ts`）。密度と距離の処理は terrain-gen の値に合わせる
  - 0.11 m の格子のセルを 15% の確率で残す（約 12 枚/m²）。間引きは青色雑音で、ばらけて均一にする
  - 高さ 0.3〜0.6 m、幅は高さ × 1.125、向きはランダム、明るさ ±6%（色相は変えない）、根元を 0.03 m 沈める
  - 描画範囲 48 m。12〜40 m で丈を 10% まで縮め、24〜40 m で 45% まで間引き、40〜48 m で消す
- 草の scatter のときだけ、地面を草の色 × 0.75 にし、ライトを 0.62 倍にする
  - terrain-gen は地形も緑なので、カードの隙間が目立たない。それに合わせる
  - 草は法線が上向きなので、デモの明るいライトでは白っぽく見える
  - 値はブラウザで walkthrough と見比べて決めた
- `camera reset` は、草の scatter のときだけ目の高さ 1.7 m から前を見る（walkthrough と同じ）

### pebbles

- 丸みのある川石を 16 個（既定）。`burial` 0.48（2026-10-30 に 0.4 から変更。地面に少し埋める）
- LOD0 / 1 / 2 は 160 / 128 / 96 頂点前後

### 進め方（ユーザー指定）

- コードは Codex（`gpt-6-luna`、reasoning **max**）に依頼する。high には下げない
- レビューは Claude のサブエージェントが行う
- Codex は `codex exec ... < /dev/null` で起動する。stdin を閉じないと入力待ちで止まる
- Codex はサンドボックスで `.git` が読み取り専用のため、コミットしない。テストを確認してからコントローラー（Claude）がコミットする
- 見た目の判断は、ブラウザで実際に描画して確認してから行う
- 見た目の微調整（苔など）で Codex の試行が続けて外れたときは、コントローラーがブラウザで値を調整する
  - テストが通っても、承認済みの見た目を後退させる変更は取り込まない
  - 2026-10-27 には、面取りがほぼ消える修正を 2 回却下した

### 未完了・保留

- npm 0.1.0 の公開（ユーザーが `npm publish` を実行する）
- 花は allium / daisy / tulip / poppy / bluebell / calla / primrose で確定。bush は今回は対象外
- ユーザーへの確認待ち: scatter のときに `collider` の項目も隠すか
- 最終の全体レビューで扱うこと
  - ブラウザでの初回生成: JIT が温まるまで 1 個 1 秒前後。Worker 化で画面は止まらない
  - WebGPU で、LOD4 の空のルートジオメトリに関する警告が出る
  - WebGPU の影カメラに対して、LOD4 がカメラの方を向かない
  - 並列実行時に時間計測テストが不安定。マシンの負荷が高いと HEAD でも木・岩の予算テストが 7 件落ちる（2026-10-29 確認）
  - スキップしている性能テスト（`VEGETATION_PERF=1`）
  - コードスタイルの統一
- デモの照明（facet のコントラストを強める案）は未回答

### UASTC / KTX2 圧縮（2026-10-30 ユーザー採用）

- 圧縮は既定 on、`compressTextures: false` で opt-out。`*Mesh` / `generate*` / `generate*Async` / `VegetationAsset` の option で指定する。利用者が `KTX2Loader` を渡した場合はそれを優先し、通常は `VegetationMesh` の初回描画時に renderer ごとの内部 loader を遅延生成して `detectSupport( renderer )` を呼ぶ。`getParts()` / `InstancedMesh` では `asset.setRenderer( renderer )` を呼ぶ
- RGBA `DataTexture` を先に表示し、UASTC エンコードは共有 Worker pool で進める。renderer が登録されるまで KTX2 transcoding は待つ。Worker のない環境では既定圧縮を行わず RGBA を維持し、transcoder を fetch しない。初回 transcode 時に Three.js の `basis_transcoder.js` と `basis_transcoder.wasm` を取得するため、利用側 bundler / server が module 相対 URL で配信できる必要がある。配置を変える場合は `setTranscoderPath()` 済みの caller-owned loader を渡す
- UASTC mode 5 を不透明色・法線、mode 13 を alpha-test 色に使う。coverage-preserving mip の後で各 mip の alpha を 0 / 255 にし、ETC2 EAC alpha の base は `0xff` に固定する。共有 Worker pool へテクスチャ単位で分散し、色変更・impostor の焼き直しは世代番号で古い結果を破棄する。RGBA は圧縮結果の到着まで表示する
- Worker が使えない場合、既定圧縮は行わず RGBA のままにする。caller-owned loader を明示した場合は main thread fallback を小さく分割する（mip / alpha 処理 8 KiB、UASTC encode 16 blocks、KTX2 packing 64 KiB 単位）。計測時の最大 slice は 2.63 ms
- alpha mask は allium / tree leaf / leafRing の全 mip で RGBA32・BC7・ETC2 とも不一致 0。alpha を二値化しても RGB PSNR の差は 0 dB（各画像 43.36 / 56.95 / 44.69 dB）。不透明テクスチャの PSNR は rock albedo が RGBA32 60.47 dB / BC7 53.16 dB、rock normal が 51.91 / 49.85 dB
- texture ごとの main sync / Worker encode+pack 時間（ms）: rock albedo 118.89 / 122.24、rock normal 107.00 / 105.34、allium 14.89 / 16.48、tree leaf 18.01 / 17.77、tree leafRing 42.93 / 47.35。公開 async API の生成開始から圧縮 texture への swap までは rock 628.46 ms、tree 393.82 ms、allium 291.22 ms（4 Worker、Node worker_threads による測定）
- GPU texture memory は ASTC / BC7 / ETC2 RGBA で RGBA8 の約 1/4、opaque ETC2 RGB で約 1/8、RGBA fallback では削減なし。library bundle 増分は 14,420 bytes minified / 4,228 bytes gzip
- 既定 on 化の Vite build（Three.js external）: `dist/index.js` は 54,143 bytes / 14,974 bytes gzip level 5（Vite 表示は 54.14 kB / 15.00 kB）。bc03149 との差分は +2,095 / +513 bytes（内部 loader 管理を含む）。`KTX2Loader` 外部 import 行は 71 / 23 bytes gzip level 5。`three/**` を external にするため loader と `ktx-parse` / `zstddec` のコードは library bundle に含まれない
- Three.js r186 の初回 transcode download: `basis_transcoder.js` 57,529 bytes / 15,101 gzip、`basis_transcoder.wasm` 527,333 / 244,594 gzip（合計 584,862 / 259,695 gzip）
- ブラウザ確認（2026-10-30、Chrome / WebGL2 / macOS）: デモは利用者 loader を渡さず内部 loader だけで動く。transcoder は Vite 配下の `three/examples/jsm/libs/basis/` から 200 で取得。compare は 5 枚、scatter（`setRenderer` 経由の InstancedMesh）は 20 枚とも RGBA（`SRGB8_ALPHA8`）を先に描いた後 ASTC 4x4（`0x93d0`）へ差し替わる。見た目は HEAD と同じで警告なし
