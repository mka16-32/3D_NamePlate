import * as THREE from 'three';
import { Font } from 'three/examples/jsm/loaders/FontLoader.js';
import { TTFLoader } from 'three/examples/jsm/loaders/TTFLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';

// ==========================================
// 1. グローバル変数定義ブロック
// ==========================================
let scene, camera, renderer, controls;

// 3Dレビュー設定
let gridHelper = null;
let gridSize = 10;
let gridPlane = 'xy';

let ambientLight = null;
let dirLight = null;

let reviewLightIntensity = 1.0;
let reviewShadowStrength = 1.0;

let graphicsQuality = 'standard';
let showWireframe = false;
let showOutline = true;
let showShadow = true;
let dimUnselectedObjects = false;

let currentTextMesh = null;
let currentPlateMesh = null;
let loadedFont = null;

// フォントキャッシュ（同じフォントの再パースを防止して高速化）
const fontCache = new Map();

let currentTextAlign = 'center';

// 選択ハイライト（枠線）管理用変数
let selectedBoxHelper = null;

// カラーパレット（リスト）管理用変数（デフォルトカラー保持）
let colorPalette = ['#ffffff', '#222222', '#00a8ff', '#00ff88', '#ff0055'];

// 寸法・パラメータ管理用の変数
let currentTextDepth = 1.5;  // 文字の厚み (1.5mm)
let currentPlateDepth = 3.0; // プレート厚み (3.0mm)
let currentScale = 1.0;      // 全体スケール倍率 (1.0x)
let currentPadding = 3.0;    // フチ余白 (3.0mm)
let currentRadius = 2.0;     // 角丸半径 (2.0mm)
let currentLineSpacing = 1.2;

// ブリッジ・独立パーツ管理用変数
let bridgeCylinders = [];
let selectedBridge = null;
let currentBridgeLength = 10.0;  // 基準長さ (10.0mm)
let currentBridgeRadius = 1.0;   // 基準半径 (直径2.0mm -> 半径1.0mm)
let currentRingTubeRadius = 1.25; // キーチェーンリング断面の半径 (初期値: 直径2.5mm / 2 = 1.25mm)

// 追加STLオブジェクト管理用変数
let customObjects = [];
let currentObjDepth = 1.5;  // 個別厚み (1.5mm)
let currentObjScale = 1.0;  // 個別縦横スケール (1.0x)

// Raycaster・クリック選択用
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

// UI要素の取得
const textInput = document.getElementById('textInput');
const dropdownMenu = document.getElementById('fontDropdownMenu');
const selectedFontLabel = document.getElementById('selectedFontLabel');
const fontPreviewText = document.getElementById('fontPreviewText');
const plateToggle = document.getElementById('plateToggle');

// ==========================================
// 2. 初期化処理（Init）ブロック
// ==========================================
function init() {
    const container = document.getElementById('canvas-container');
    if (!container) return;

    // Scene
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1a1a);

    // Camera
    camera = new THREE.PerspectiveCamera(
        45,
        container.clientWidth / container.clientHeight,
        0.1,
        1000
    );
    camera.position.set(0, 10, 70);

    // Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    container.appendChild(renderer.domElement);

    // Controls
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.minDistance = 10;
    controls.maxDistance = Infinity;
    controls.rotateSpeed = 0.5;
    controls.zoomSpeed = 1.0;
    controls.panSpeed = 0.5;

    ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
    scene.add(ambientLight);

    dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
    dirLight.position.set(5, 10, 7.5);
    dirLight.castShadow = true;
    scene.add(dirLight);

    // イベントリスナー設定
    window.addEventListener('resize', onWindowResize);

    if (textInput) {
        textInput.addEventListener('input', update3DScene);
    }

    if (plateToggle) {
        plateToggle.addEventListener('change', updatePlate);
    }

    // 文字揃えボタン
    const textAlignButtons = document.querySelectorAll('[data-text-align]');

    textAlignButtons.forEach((button) => {
        button.addEventListener('click', () => {
            currentTextAlign = button.dataset.textAlign;

            // ボタンの選択状態を更新
            textAlignButtons.forEach((btn) => {
                btn.classList.remove('btn-primary');
            });

            button.classList.add('btn-primary');

            // 3D文字を更新
            update3DScene();
        });
    });

    // --- UIスライダーのイベントリスナー設定 ---
    const scaleInput = document.getElementById('scaleInput');
    const scaleValue = document.getElementById('scaleValue');
    if (scaleInput) {
        scaleInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            currentScale = val;
            if (scaleValue) scaleValue.textContent = `${val.toFixed(1)}x`;

            if (currentTextMesh) {
                currentTextMesh.scale.set(currentScale, currentScale, 1.0);
            }
            if (currentPlateMesh) {
                currentPlateMesh.scale.set(currentScale, currentScale, 1.0);
            }

            syncBridgeZPositionAndRadius();
            syncKeychainRingsZPosition();
            if (selectedBoxHelper) selectedBoxHelper.update();
            updateDimensionsUI();
            syncFloatingTransformPanel(selectedBridge);
        });
    }

    const textDepthInput = document.getElementById('textDepthInput');
    const textDepthValue = document.getElementById('textDepthValue');
    if (textDepthInput) {
        textDepthInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            currentTextDepth = val;
            if (textDepthValue) textDepthValue.textContent = val.toFixed(1);

            update3DScene();
            syncBridgeZPositionAndRadius();
            syncKeychainRingsZPosition();
        });
    }

    const plateDepthInput = document.getElementById('plateDepthInput');
    const plateDepthValue = document.getElementById('plateDepthValue');
    if (plateDepthInput) {
        plateDepthInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            currentPlateDepth = val;
            if (plateDepthValue) plateDepthValue.textContent = val.toFixed(1);

            updatePlate();
        });
    }

    const paddingInput = document.getElementById('paddingInput');
    const paddingValue = document.getElementById('paddingValue');
    if (paddingInput) {
        paddingInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            currentPadding = val;
            if (paddingValue) paddingValue.textContent = val.toFixed(1);
            updatePlate();
        });
    }

    const radiusInput = document.getElementById('radiusInput');
    const radiusValue = document.getElementById('radiusValue');
    if (radiusInput) {
        radiusInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            currentRadius = val;
            if (radiusValue) radiusValue.textContent = val.toFixed(1);
            updatePlate();
        });
    }

    const bridgeRadiusInput = document.getElementById('bridgeRadiusInput');
    const bridgeRadiusValue = document.getElementById('bridgeRadiusValue');
    if (bridgeRadiusInput) {
        bridgeRadiusInput.addEventListener('input', (e) => {
            const diameter = parseFloat(e.target.value);
            currentBridgeRadius = diameter / 2;
            if (bridgeRadiusValue) bridgeRadiusValue.textContent = `${diameter.toFixed(1)}mm`;

            if (selectedBridge && selectedBridge.userData.isBridge) {
                selectedBridge.userData.baseRadius = currentBridgeRadius;
                const length = selectedBridge.userData.baseLength * currentScale;

                selectedBridge.geometry.dispose();
                const newGeo = new THREE.CylinderGeometry(currentBridgeRadius, currentBridgeRadius, length, 16);
                newGeo.rotateZ(Math.PI / 2);
                selectedBridge.geometry = newGeo;
                if (selectedBoxHelper) selectedBoxHelper.update();
                syncFloatingTransformPanel(selectedBridge);
            }
            updateDimensionsUI();
        });
    }

    const bridgeLengthInput = document.getElementById('bridgeLengthInput');
    const bridgeLengthValue = document.getElementById('bridgeLengthValue');
    if (bridgeLengthInput) {
        bridgeLengthInput.addEventListener('input', (e) => {
            currentBridgeLength = parseFloat(e.target.value);
            if (bridgeLengthValue) bridgeLengthValue.textContent = `${currentBridgeLength.toFixed(1)}mm`;

            if (selectedBridge && selectedBridge.userData.isBridge) {
                selectedBridge.userData.baseLength = currentBridgeLength;
                const radius = selectedBridge.userData.baseRadius || currentBridgeRadius;
                const length = currentBridgeLength * currentScale;

                selectedBridge.geometry.dispose();
                const newGeo = new THREE.CylinderGeometry(radius, radius, length, 16);
                newGeo.rotateZ(Math.PI / 2);
                selectedBridge.geometry = newGeo;
                if (selectedBoxHelper) selectedBoxHelper.update();
                syncFloatingTransformPanel(selectedBridge);
            }
            updateDimensionsUI();
        });
    }

    const ringTubeDiameterInput = document.getElementById('ringTubeDiameterInput');
    const ringTubeDiameterValue = document.getElementById('ringTubeDiameterValue');
    if (ringTubeDiameterInput) {
        ringTubeDiameterInput.addEventListener('input', (e) => {
            const diameter = parseFloat(e.target.value);
            currentRingTubeRadius = diameter / 2;
            if (ringTubeDiameterValue) ringTubeDiameterValue.textContent = `${diameter.toFixed(1)}mm`;

            if (selectedBridge && selectedBridge.userData.type === 'keychainRing') {
                selectedBridge.userData.tubeRadius = currentRingTubeRadius;
                updateKeychainRingGeometry(selectedBridge);
                if (selectedBoxHelper) selectedBoxHelper.update();
                updateDimensionsUI();
                syncFloatingTransformPanel(selectedBridge);
            }
        });
    }

    const objScaleInput = document.getElementById('objScaleInput');
    const objScaleValue = document.getElementById('objScaleValue');
    if (objScaleInput) {
        objScaleInput.addEventListener('input', (e) => {
            currentObjScale = parseFloat(e.target.value);
            if (objScaleValue) objScaleValue.textContent = `${currentObjScale.toFixed(1)}x`;

            if (selectedBridge && selectedBridge.userData.isCustomObj) {
                selectedBridge.userData.baseScale = currentObjScale;
                updateCustomObjectScale(selectedBridge);
                if (selectedBoxHelper) selectedBoxHelper.update();
                updateDimensionsUI();
                syncFloatingTransformPanel(selectedBridge);
            }
        });
    }

    const objDepthInput = document.getElementById('objDepthInput');
    const objDepthValue = document.getElementById('objDepthValue');
    if (objDepthInput) {
        objDepthInput.addEventListener('input', (e) => {
            currentObjDepth = parseFloat(e.target.value);
            if (objDepthValue) objDepthValue.textContent = `${currentObjDepth.toFixed(1)}mm`;

            if (selectedBridge && selectedBridge.userData.isCustomObj) {
                selectedBridge.userData.baseDepth = currentObjDepth;
                updateCustomObjectScale(selectedBridge);
                if (selectedBoxHelper) selectedBoxHelper.update();
                updateDimensionsUI();
                syncFloatingTransformPanel(selectedBridge);
            }
        });
    }

    // ボタンイベント設定
    const addBridgeBtn = document.getElementById('addBridgeBtn');
    if (addBridgeBtn) addBridgeBtn.addEventListener('click', addBridgeCylinder);

    const addStlBtn = document.getElementById('addStlBtn');
    const stlDropdownBtn = document.getElementById('stlDropdownBtn');
    const stlDropdownMenu = document.getElementById('stlDropdownMenu');
    const selectedStlLabel = document.getElementById('selectedStlLabel');
    const stlSelect = document.getElementById('stlSelect');
    const uploadModelBtn = document.getElementById('uploadModelBtn');
    const modelUploadInput = document.getElementById('modelUploadInput');

    let stlList = [];

    // STL一覧をJSONから読み込む
    async function loadStlList() {
        if (!stlDropdownMenu) return;

        try {
            const response = await fetch('STL/stl-list.json', {
                cache: 'no-cache'
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            stlList = await response.json();

            stlDropdownMenu.innerHTML = '';

            if (!Array.isArray(stlList) || stlList.length === 0) {
                stlDropdownMenu.innerHTML = `
                <li>
                    <span class="text-base-content/50">
                        STLファイルがありません
                    </span>
                </li>
            `;
                return;
            }

            stlList.forEach((stl, index) => {
                const li = document.createElement('li');

                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = `${stl.name} (${stl.file.split('/').pop()})`;

                button.addEventListener('click', () => {
                    if (stlSelect) {
                        stlSelect.value = stl.file;
                    }

                    if (selectedStlLabel) {
                        selectedStlLabel.textContent =
                            `${stl.name} (${stl.file.split('/').pop()})`;
                    }

                    // DaisyUIのdropdownを閉じる
                    if (stlDropdownBtn) {
                        stlDropdownBtn.blur();
                    }
                });

                li.appendChild(button);
                stlDropdownMenu.appendChild(li);

                // 最初のSTLを初期選択
                if (index === 0 && stlSelect) {
                    stlSelect.value = stl.file;

                    if (selectedStlLabel) {
                        selectedStlLabel.textContent =
                            `${stl.name} (${stl.file.split('/').pop()})`;
                    }
                }
            });

        } catch (error) {
            console.error('STL一覧の読み込みに失敗しました:', error);

            stlDropdownMenu.innerHTML = `
            <li>
                <span class="text-error">
                    STL一覧を読み込めませんでした
                </span>
            </li>
        `;
        }
    }

    // 選択したSTLを追加
    if (addStlBtn) {
        addStlBtn.addEventListener('click', () => {
            const filePath = stlSelect ? stlSelect.value : '';

            if (!filePath) {
                showDaisyToast('STLを選択してください。', 'warning');
                return;
            }

            loadCustomSTL(filePath);
        });
    }

    if (uploadModelBtn && modelUploadInput) {
        uploadModelBtn.addEventListener('click', () => modelUploadInput.click());
        modelUploadInput.addEventListener('change', async () => {
            const file = modelUploadInput.files && modelUploadInput.files[0];
            if (!file) return;

            try {
                await loadUploadedModel(file);
            } finally {
                modelUploadInput.value = '';
            }
        });
    }

    const deleteBridgeBtn = document.getElementById('deleteBridgeBtn');
    if (deleteBridgeBtn) deleteBridgeBtn.addEventListener('click', deleteSelectedBridge);

    // --- 左上フローティング・トランスフォームパネルの操作 ---
    const partPosXInput = document.getElementById('partPosXInput');
    const partPosYInput = document.getElementById('partPosYInput');
    const partPosZInput = document.getElementById('partPosZInput');
    const partRotXInput = document.getElementById('partRotXInput');
    const partRotYInput = document.getElementById('partRotYInput');
    const partRotZInput = document.getElementById('partRotZInput');
    const partSizeXInput = document.getElementById('partSizeXInput');
    const partSizeYInput = document.getElementById('partSizeYInput');
    const partSizeZInput = document.getElementById('partSizeZInput');
    const resetPartPosBtn = document.getElementById('resetPartPosBtn');
    const toggleTransformPanelBtn = document.getElementById('toggleTransformPanelBtn');
    const transformPanelBody = document.getElementById('transformPanelBody');

    const handlePartTransformChange = () => {
        if (!selectedBridge) return;
        const isFixed = (selectedBridge === currentTextMesh || selectedBridge === currentPlateMesh);
        if (isFixed) return;

        const x = parseFloat(partPosXInput.value);
        const y = parseFloat(partPosYInput.value);
        const z = parseFloat(partPosZInput.value);
        const rotXDeg = partRotXInput ? parseFloat(partRotXInput.value) : 0;
        const rotYDeg = partRotYInput ? parseFloat(partRotYInput.value) : 0;
        const rotZDeg = partRotZInput ? parseFloat(partRotZInput.value) : 0;
        const axisScale = getTransformAxisScale(selectedBridge);
        const baseDimensions = getTransformBaseDimensions(selectedBridge);
        axisScale.x = parseFloat(partSizeXInput.value) / baseDimensions.x;
        axisScale.y = parseFloat(partSizeYInput.value) / baseDimensions.y;
        axisScale.z = parseFloat(partSizeZInput.value) / baseDimensions.z;

        selectedBridge.position.set(x, y, z);
        selectedBridge.rotation.set(
            THREE.MathUtils.degToRad(rotXDeg),
            THREE.MathUtils.degToRad(rotYDeg),
            THREE.MathUtils.degToRad(rotZDeg)
        );

        if (selectedBridge.userData) {
            selectedBridge.userData.userMoved = true;
            selectedBridge.userData.userZMoved = true;
        }

        if (selectedBridge.userData.isCustomObj) {
            updateCustomObjectScale(selectedBridge);
        } else {
            applyTransformAxisScale(selectedBridge);
        }

        document.getElementById('partPosXValue').textContent = `${x.toFixed(1)}mm`;
        document.getElementById('partPosYValue').textContent = `${y.toFixed(1)}mm`;
        document.getElementById('partPosZValue').textContent = `${z.toFixed(1)}mm`;
        const rotXVal = document.getElementById('partRotXValue');
        const rotYVal = document.getElementById('partRotYValue');
        const rotZVal = document.getElementById('partRotZValue');
        if (rotXVal) rotXVal.textContent = `${Math.round(rotXDeg)}°`;
        if (rotYVal) rotYVal.textContent = `${Math.round(rotYDeg)}°`;
        if (rotZVal) rotZVal.textContent = `${Math.round(rotZDeg)}°`;
        document.getElementById('partSizeXValue').textContent = formatMillimeters(parseFloat(partSizeXInput.value));
        document.getElementById('partSizeYValue').textContent = formatMillimeters(parseFloat(partSizeYInput.value));
        document.getElementById('partSizeZValue').textContent = formatMillimeters(parseFloat(partSizeZInput.value));

        if (selectedBoxHelper) selectedBoxHelper.update();
        updateDimensionsUI();
    };

    if (partPosXInput) partPosXInput.addEventListener('input', handlePartTransformChange);
    if (partPosYInput) partPosYInput.addEventListener('input', handlePartTransformChange);
    if (partPosZInput) partPosZInput.addEventListener('input', handlePartTransformChange);
    if (partRotXInput) partRotXInput.addEventListener('input', handlePartTransformChange);
    if (partRotYInput) partRotYInput.addEventListener('input', handlePartTransformChange);
    if (partRotZInput) partRotZInput.addEventListener('input', handlePartTransformChange);
    if (partSizeXInput) partSizeXInput.addEventListener('input', handlePartTransformChange);
    if (partSizeYInput) partSizeYInput.addEventListener('input', handlePartTransformChange);
    if (partSizeZInput) partSizeZInput.addEventListener('input', handlePartTransformChange);

    if (resetPartPosBtn) {
        resetPartPosBtn.addEventListener('click', () => {
            if (!selectedBridge) return;
            const isPlateEnabled = plateToggle ? plateToggle.checked : false;
            const defaultZ = isPlateEnabled ? (currentTextDepth / 2) + 0.01 : 0;

            selectedBridge.position.set(0, 0, defaultZ);
            selectedBridge.rotation.set(0, 0, 0);

            if (selectedBridge.userData) {
                selectedBridge.userData.userMoved = false;
                selectedBridge.userData.userZMoved = false;
                selectedBridge.userData.transformAxisScale = { x: 1, y: 1, z: 1 };
                if (selectedBridge.userData.isCustomObj) {
                    updateCustomObjectScale(selectedBridge);
                } else {
                    applyTransformAxisScale(selectedBridge);
                }
            }
            updateKeychainPosition();
            syncFloatingTransformPanel(selectedBridge);
            if (selectedBoxHelper) selectedBoxHelper.update();
            updateDimensionsUI();
            resetPartPosBtn.blur();
        });
    }

    if (toggleTransformPanelBtn && transformPanelBody) {
        toggleTransformPanelBtn.addEventListener('click', () => {
            const isHidden = transformPanelBody.classList.toggle('hidden');
            toggleTransformPanelBtn.textContent = isHidden ? '+' : '−';
            toggleTransformPanelBtn.title = isHidden ? 'パネルを展開' : 'パネルを折りたたむ';
            toggleTransformPanelBtn.setAttribute('aria-expanded', String(!isHidden));
        });
    }

    // キーチェーン穴追加ボタン
    const addKeychainHoleBtn = document.getElementById('addKeychainHoleBtn');
    if (addKeychainHoleBtn) {
        addKeychainHoleBtn.addEventListener('click', () => {
            const ringMesh = createKeychainRingMesh();
            ringMesh.position.set(0, 15, 0);

            scene.add(ringMesh);
            bridgeCylinders.push(ringMesh);

            syncKeychainRingsZPosition();
            selectBridge(ringMesh);
            updateDimensionsUI();
        });
    }

    // 3D操作感度スライダー
    const rotateSpeedInput = document.getElementById('rotateSpeedInput');
    const rotateSpeedValue = document.getElementById('rotateSpeedValue');
    if (rotateSpeedInput) {
        rotateSpeedInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            if (controls) controls.rotateSpeed = val;
            if (rotateSpeedValue) rotateSpeedValue.textContent = val.toFixed(1);
        });
    }

    const zoomSpeedInput = document.getElementById('zoomSpeedInput');
    const zoomSpeedValue = document.getElementById('zoomSpeedValue');
    if (zoomSpeedInput) {
        zoomSpeedInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            if (controls) controls.zoomSpeed = val;
            if (zoomSpeedValue) zoomSpeedValue.textContent = val.toFixed(1);
        });
    }

    const panSpeedInput = document.getElementById('panSpeedInput');
    const panSpeedValue = document.getElementById('panSpeedValue');
    if (panSpeedInput) {
        panSpeedInput.addEventListener('input', (e) => {
            const val = parseFloat(e.target.value);
            if (controls) controls.panSpeed = val;
            if (panSpeedValue) panSpeedValue.textContent = val.toFixed(1);
        });
    }

    const lineSpacingInput = document.getElementById('lineSpacingInput');
    const lineSpacingValue = document.getElementById('lineSpacingValue');

    if (lineSpacingInput) {
        lineSpacingInput.addEventListener('input', (e) => {
            currentLineSpacing = parseFloat(e.target.value);

            if (lineSpacingValue) {
                lineSpacingValue.textContent = currentLineSpacing.toFixed(1);
            }

            update3DScene();
        });
    }

    initDragControls();
    initFontMenu();
    initDriverGuide();
    loadStlList();
    initGrid();
    animate();
}

// ==========================================
// 3. 角丸プレート生成ブロック
// ==========================================
function createRoundedPlate(width, height, depth = 0.4, radius = 0.4, color = 0x222222) {
    const shape = new THREE.Shape();
    const x = -width / 2;
    const y = -height / 2;

    shape.moveTo(x + radius, y);
    shape.lineTo(x + width - radius, y);
    shape.quadraticCurveTo(x + width, y, x + width, y + radius);
    shape.lineTo(x + width, y + height - radius);
    shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    shape.lineTo(x + radius, y + height);
    shape.quadraticCurveTo(x, y + height, x, y + height - radius);
    shape.lineTo(x, y + radius);
    shape.quadraticCurveTo(x, y, x + radius, y);

    const extrudeSettings = {
        depth: depth,
        bevelEnabled: true,
        bevelSegments: 3,
        steps: 1,
        bevelSize: 0.08,
        bevelThickness: 0.08
    };

    const geometry = new THREE.ExtrudeGeometry(shape, extrudeSettings);
    geometry.center();

    const material = new THREE.MeshStandardMaterial({
        color: color,
        roughness: 0.4,
        metalness: 0.1
    });

    const plateMesh = new THREE.Mesh(geometry, material);
    plateMesh.castShadow = true;
    plateMesh.receiveShadow = true;

    return plateMesh;
}

function updatePlate() {
    if (selectedBridge === currentPlateMesh) {
        selectBridge(null);
    }

    if (currentPlateMesh) {
        scene.remove(currentPlateMesh);
        currentPlateMesh.geometry.dispose();
        currentPlateMesh.material.dispose();
        currentPlateMesh = null;
    }

    const isEnabled = plateToggle ? plateToggle.checked : false;

    if (!isEnabled || !currentTextMesh) {
        if (currentTextMesh) {
            currentTextMesh.position.set(0, 0, 0);
            currentTextMesh.rotation.x = 0;
        }

        syncBridgeZPositionAndRadius();
        syncKeychainRingsZPosition();
        updateKeychainPosition();
        updateDimensionsUI();
        renderPartLists();
        return;
    }

    // テキスト全体の現在のバウンディングボックスを取得
    currentTextMesh.updateMatrixWorld(true);

    const bbox = new THREE.Box3().setFromObject(currentTextMesh);
    const size = new THREE.Vector3();

    bbox.getSize(size);

    const localWidth = size.x / currentScale;
    const localHeight = size.y / currentScale;

    const plateWidth = localWidth + (currentPadding * 2);
    const plateHeight = localHeight + (currentPadding * 2);

    const safeRadius = Math.min(
        currentRadius,
        Math.min(plateWidth, plateHeight) / 2 - 0.1
    );

    currentPlateMesh = createRoundedPlate(
        plateWidth,
        plateHeight,
        currentPlateDepth,
        Math.max(0.1, safeRadius),
        0x222222
    );

    currentPlateMesh.position.set(
        0,
        0,
        0
    );

    currentPlateMesh.scale.set(
        currentScale,
        currentScale,
        1.0
    );

    scene.add(currentPlateMesh);

    currentTextMesh.rotation.x = 0;

    currentTextMesh.position.set(
        0,
        0,
        (currentPlateDepth / 2) + 0.01
    );

    syncBridgeZPositionAndRadius();
    syncKeychainRingsZPosition();
    updateKeychainPosition();
    updateDimensionsUI();
    renderPartLists();
}

// ==========================================
// 4. 3Dテキスト更新ブロック
// ==========================================
function update3DScene() {
    if (!loadedFont) return;

    if (selectedBridge === currentTextMesh) {
        selectBridge(null);
    }

    // 現在のテキストGroupを削除
    if (currentTextMesh) {
        scene.remove(currentTextMesh);

        currentTextMesh.traverse((child) => {
            if (child.geometry) {
                child.geometry.dispose();
            }

            if (child.material) {
                if (Array.isArray(child.material)) {
                    child.material.forEach((material) => material.dispose());
                } else {
                    child.material.dispose();
                }
            }
        });

        currentTextMesh = null;
    }

    const text = textInput
        ? (textInput.value || 'Preview')
        : 'Preview';

    // Enterで行ごとに分割
    const lines = text.split(/\r?\n/);

    const textGroup = new THREE.Group();

    const fontSize = 10.0;

    // 行間
    const lineHeight = fontSize * currentLineSpacing;

    // 各行の情報を一時保存
    const lineData = [];

    // ------------------------------------------
    // 各行の文字を生成
    // ------------------------------------------
    lines.forEach((line, index) => {
        // 完全な空行でも行の高さを確保
        const lineText = line.length > 0 ? line : ' ';

        const textGeo = new TextGeometry(lineText, {
            font: loadedFont,
            size: fontSize,
            height: currentTextDepth,
            curveSegments: 12,
            bevelEnabled: true,
            bevelThickness: 0.1,
            bevelSize: 0.05,
            bevelOffset: 0,
            bevelSegments: 5
        });

        textGeo.computeBoundingBox();

        const lineBox = textGeo.boundingBox;

        // 各行の左端を0に揃える
        const lineMinX = lineBox.min.x;
        const lineWidth = lineBox.max.x - lineBox.min.x;

        textGeo.translate(
            -lineMinX,
            0,
            0
        );

        const textMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            roughness: 0.2,
            metalness: 0.3
        });

        const lineMesh = new THREE.Mesh(
            textGeo,
            textMat
        );

        lineMesh.castShadow = true;
        lineMesh.receiveShadow = true;

        lineMesh.position.y = -index * lineHeight;

        textGroup.add(lineMesh);

        lineData.push({
            mesh: lineMesh,
            width: lineWidth
        });
    });

    // ------------------------------------------
    // 一番長い行の幅を取得
    // ------------------------------------------
    const maxWidth = Math.max(
        ...lineData.map((line) => line.width)
    );

    // ------------------------------------------
    // 左・中央・右揃え
    // ------------------------------------------
    lineData.forEach((line) => {
        let x = 0;

        if (currentTextAlign === 'left') {
            // 左端を最大幅の左端に合わせる
            x = 0;
        } else if (currentTextAlign === 'center') {
            // 行の中心を最大幅の中心に合わせる
            x = (maxWidth - line.width) / 2;
        } else if (currentTextAlign === 'right') {
            // 行の右端を最大幅の右端に合わせる
            x = maxWidth - line.width;
        }

        line.mesh.position.x = x;
    });

    // ------------------------------------------
    // Group全体を中央に配置
    // ------------------------------------------
    textGroup.updateMatrixWorld(true);

    const textBox = new THREE.Box3().setFromObject(textGroup);

    const textCenter = new THREE.Vector3();
    textBox.getCenter(textCenter);

    textGroup.children.forEach((child) => {
        child.position.x -= textCenter.x;
        child.position.y -= textCenter.y;
    });

    // ------------------------------------------
    // 全体スケール
    // ------------------------------------------
    textGroup.scale.set(
        currentScale,
        currentScale,
        1.0
    );

    currentTextMesh = textGroup;

    scene.add(currentTextMesh);

    updatePlate();
    renderPartLists();
}

// TTF / OTF フォントを読み込み、Three.js の Font インスタンスに変換して適用
function loadAndApplyFont(fontPath) {
    if (!fontPath) return;

    // キャッシュ済みの場合は即座に適用
    if (fontCache.has(fontPath)) {
        loadedFont = fontCache.get(fontPath);
        update3DScene();
        return;
    }

    const loader = new TTFLoader();
    loader.load(
        fontPath,
        (json) => {
            const font = new Font(json);
            fontCache.set(fontPath, font);
            loadedFont = font;
            update3DScene();
        },
        undefined,
        (error) => {
            console.error(`フォントファイルの読み込みに失敗しました: ${fontPath}`, error);
            showDaisyToast('フォントファイルの読み込みに失敗しました。', 'error');
        }
    );
}

// ==========================================
// 5. パーツ追加・管理ブロック（ブリッジ・キーチェーン・STL・カラー変更）
// ==========================================

function showDaisyToast(message, type = 'warning') {
    let container = document.getElementById('daisyToastContainer');
    if (!container) {
        container = document.createElement('div');
        container.id = 'daisyToastContainer';
        container.className = 'toast toast-top toast-center z-50 pointer-events-none';
        document.body.appendChild(container);
    }

    const alertEl = document.createElement('div');
    const alertClass = type === 'error' ? 'alert-error' : (type === 'success' ? 'alert-success' : 'alert-warning');
    alertEl.className = `alert ${alertClass} shadow-lg text-sm flex items-center gap-2 pointer-events-auto transition-all duration-300 opacity-0 translate-y-[-10px]`;

    alertEl.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" class="stroke-current shrink-0 h-6 w-6" fill="none" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
        </svg>
        <span>${message}</span>
    `;

    container.appendChild(alertEl);

    requestAnimationFrame(() => {
        alertEl.classList.remove('opacity-0', 'translate-y-[-10px]');
    });

    setTimeout(() => {
        alertEl.classList.add('opacity-0', 'translate-y-[-10px]');
        setTimeout(() => alertEl.remove(), 300);
    }, 3000);
}

function loadColorPalette() {
    const saved = localStorage.getItem('app_color_palette');
    if (saved) {
        try {
            colorPalette = JSON.parse(saved);
        } catch (e) {
            console.error('カラーパレットの復元に失敗しました:', e);
        }
    }
    renderColorPaletteUI();
}

function saveColorPalette() {
    localStorage.setItem('app_color_palette', JSON.stringify(colorPalette));
    renderColorPaletteUI();
}

function addColorToPalette(hexColor) {
    if (!colorPalette.includes(hexColor)) {
        colorPalette.push(hexColor);
        saveColorPalette();
    }
}

function removeColorFromPalette(hexColor) {
    colorPalette = colorPalette.filter(c => c !== hexColor);
    saveColorPalette();
}

function renderColorPaletteUI() {
    const paletteContainer = document.getElementById('colorPaletteContainer');
    if (!paletteContainer) return;

    paletteContainer.innerHTML = '';

    colorPalette.forEach((hex) => {
        const item = document.createElement('div');
        item.className = 'flex items-center gap-1 bg-base-200 p-1 rounded-lg';

        const btn = document.createElement('button');
        btn.className = 'w-8 h-8 rounded-md border border-base-content/20 shadow-sm transition-transform active:scale-95';
        btn.style.backgroundColor = hex;
        btn.title = `選択中のパーツを ${hex} に変更`;
        btn.addEventListener('click', () => {
            applyColorToSelectedObject(hex);
        });

        const delBtn = document.createElement('button');
        delBtn.className = 'btn btn-ghost btn-xs text-error px-1';
        delBtn.textContent = '✕';
        delBtn.title = 'パレットから削除';
        delBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            removeColorFromPalette(hex);
        });

        item.appendChild(btn);
        item.appendChild(delBtn);
        paletteContainer.appendChild(item);
    });
}

function applyColorToSelectedObject(hexColor) {
    if (!selectedBridge) {
        showDaisyToast(
            '色を変更したいオブジェクトを3D画面上でクリックして選択してください。',
            'warning'
        );
        return;
    }

    // 複数行テキスト（Group）の場合
    if (selectedBridge === currentTextMesh && currentTextMesh.isGroup) {
        currentTextMesh.traverse((child) => {
            if (child.isMesh && child.material) {
                child.material.color.set(hexColor);
            }
        });

        currentTextMesh.userData.hexColor = hexColor;
        return;
    }

    // プレート・追加パーツなど通常のMesh
    if (selectedBridge.material) {
        selectedBridge.material.color.set(hexColor);
        selectedBridge.userData.hexColor = hexColor;
    }
}

function updateKeychainRingGeometry(mesh) {
    if (!mesh || mesh.userData.type !== 'keychainRing') return;

    const outerRadius = 5.0;
    const tubeRadius = mesh.userData.tubeRadius || currentRingTubeRadius;
    const ringRadius = outerRadius - tubeRadius;

    mesh.geometry.dispose();
    mesh.geometry = new THREE.TorusGeometry(ringRadius, tubeRadius, 16, 32);
    mesh.userData.transformBaseDimensions = getGeometryDimensions(mesh.geometry);
}

function createKeychainRingMesh() {
    const mesh = new THREE.Mesh(
        new THREE.BufferGeometry(),
        new THREE.MeshStandardMaterial({
            color: 0x00a8ff,
            roughness: 0.4,
            metalness: 0.2
        })
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    mesh.userData = {
        isBridgeOrPart: true,
        type: 'keychainRing',
        tubeRadius: currentRingTubeRadius,
        userMoved: false,
        transformAxisScale: { x: 1, y: 1, z: 1 }
    };

    mesh.scale.set(1.0, 1.0, 1.0);

    updateKeychainRingGeometry(mesh);
    return mesh;
}

function syncKeychainRingsZPosition() {
    if (!Array.isArray(bridgeCylinders)) return;

    bridgeCylinders.forEach((obj) => {
        if (obj.userData && obj.userData.type === 'keychainRing') {
            applyTransformAxisScale(obj);
        }
    });

    updateKeychainPosition();
}

function addBridgeCylinder() {
    const radius = currentBridgeRadius;
    const length = currentBridgeLength * currentScale;

    const geometry = new THREE.CylinderGeometry(radius, radius, length, 16);
    geometry.rotateZ(Math.PI / 2);

    const material = new THREE.MeshStandardMaterial({
        color: 0x00a8ff,
        roughness: 0.3,
        metalness: 0.2
    });

    const cylinder = new THREE.Mesh(geometry, material);
    cylinder.castShadow = true;

    const isPlateEnabled = plateToggle ? plateToggle.checked : false;
    const zPos = isPlateEnabled ? (currentTextDepth / 2) + 0.01 : 0;

    cylinder.position.set(0, 0, zPos);
    cylinder.userData = {
        isBridge: true,
        baseLength: currentBridgeLength,
        baseRadius: currentBridgeRadius,
        transformAxisScale: { x: 1, y: 1, z: 1 },
        transformBaseDimensions: {
            x: currentBridgeLength * currentScale,
            y: currentBridgeRadius * 2,
            z: currentBridgeRadius * 2
        }
    };

    scene.add(cylinder);
    bridgeCylinders.push(cylinder);
    selectBridge(cylinder);
    updateDimensionsUI();
}

function loadCustomSTL(filePath) {
    const loader = new STLLoader();

    loader.load(filePath, (geometry) => {
        geometry.center();
        const material = new THREE.MeshStandardMaterial({
            color: 0x00ff88,
            roughness: 0.3,
            metalness: 0.2
        });
        const mesh = new THREE.Mesh(geometry, material);
        try {
            addCustomObject(mesh, filePath.split('/').pop());
        } catch (error) {
            console.error(`STLファイルの読み込みに失敗しました: ${filePath}`, error);
            showDaisyToast('STLファイルの読み込みに失敗しました。', 'error');
        }
    }, undefined, (error) => {
        console.error(`STLファイルの読み込みに失敗しました: ${filePath}`, error);
        showDaisyToast('STLファイルの読み込みに失敗しました。', 'error');
    });
}

async function loadUploadedModel(file) {
    const extension = file.name.split('.').pop().toLowerCase();
    if (extension !== 'stl' && extension !== '3mf') {
        showDaisyToast('STLまたは3MFファイルを選択してください。', 'warning');
        return;
    }

    try {
        const buffer = await file.arrayBuffer();
        let model;

        if (extension === 'stl') {
            const geometry = new STLLoader().parse(buffer);
            geometry.center();
            model = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
                color: 0x00ff88,
                roughness: 0.3,
                metalness: 0.2
            }));
        } else {
            model = new ThreeMFLoader().parse(buffer);
        }

        addCustomObject(model, file.name);
        showDaisyToast(`${file.name}を追加しました。`, 'success');
    } catch (error) {
        console.error(`3Dファイルの読み込みに失敗しました: ${file.name}`, error);
        showDaisyToast('3Dファイルの読み込みに失敗しました。ファイル形式を確認してください。', 'error');
    }
}

function addCustomObject(model, sourceName) {
    const bounds = new THREE.Box3().setFromObject(model);
    if (bounds.isEmpty()) {
        throw new Error(`3Dファイルに表示可能な形状がありません: ${sourceName}`);
    }

    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    if (![center.x, center.y, center.z, size.x, size.y, size.z].every(Number.isFinite)) {
        throw new Error(`3Dファイルの寸法が不正です: ${sourceName}`);
    }

    const object = new THREE.Group();
    object.add(model);
    object.updateMatrixWorld(true);
    const centerInObject = object.worldToLocal(center.clone());
    model.position.sub(centerInObject);
    model.traverse((child) => {
        if (child.isMesh) child.castShadow = true;
    });

    object.userData = {
        isCustomObj: true,
        originalZSize: size.z || 1.0,
        originalSize: size,
        sourceName,
        baseDepth: currentObjDepth,
        baseScale: currentObjScale,
        transformAxisScale: { x: 1, y: 1, z: 1 }
    };

    updateCustomObjectScale(object);
    scene.add(object);
    customObjects.push(object);
    bridgeCylinders.push(object);
    selectBridge(object);
    updateDimensionsUI();
}

function updateCustomObjectScale(mesh) {
    if (!mesh || !mesh.userData.isCustomObj) return;

    if (!mesh.userData.userZMoved) {
        const isPlateEnabled = plateToggle ? plateToggle.checked : false;
        const targetZ = isPlateEnabled ? (currentTextDepth / 2) + 0.01 : 0;
        mesh.position.set(0, 0, targetZ);
    }

    const individualScale = mesh.userData.baseScale || currentObjScale;
    const finalXYScale = currentScale * individualScale;
    const zScale = mesh.userData.baseDepth / mesh.userData.originalZSize;
    const axisScale = getTransformAxisScale(mesh);
    mesh.userData.transformBaseDimensions = {
        x: mesh.userData.originalSize.x * finalXYScale,
        y: mesh.userData.originalSize.y * finalXYScale,
        z: mesh.userData.baseDepth
    };
    mesh.scale.set(finalXYScale * axisScale.x, finalXYScale * axisScale.y, zScale * axisScale.z);
}

function getGeometryDimensions(geometry) {
    geometry.computeBoundingBox();
    const size = new THREE.Vector3();
    geometry.boundingBox.getSize(size);
    return { x: size.x, y: size.y, z: size.z };
}

function formatMillimeters(value) {
    return `${(Math.round((value + Number.EPSILON) * 10) / 10).toFixed(1)}mm`;
}

function getTransformBaseDimensions(mesh) {
    if (mesh.userData.isBridge) {
        mesh.userData.transformBaseDimensions = {
            x: mesh.userData.baseLength * currentScale,
            y: mesh.userData.baseRadius * 2,
            z: mesh.userData.baseRadius * 2
        };
    } else if (mesh.userData.isCustomObj) {
        const individualScale = mesh.userData.baseScale || currentObjScale;
        mesh.userData.transformBaseDimensions = {
            x: mesh.userData.originalSize.x * currentScale * individualScale,
            y: mesh.userData.originalSize.y * currentScale * individualScale,
            z: mesh.userData.baseDepth
        };
    } else if (!mesh.userData.transformBaseDimensions && mesh.geometry) {
        mesh.userData.transformBaseDimensions = getGeometryDimensions(mesh.geometry);
    }

    return mesh.userData.transformBaseDimensions || { x: 1, y: 1, z: 1 };
}

function getTransformAxisScale(mesh) {
    if (!mesh.userData.transformAxisScale) {
        mesh.userData.transformAxisScale = { x: 1, y: 1, z: 1 };
    }

    return mesh.userData.transformAxisScale;
}

function applyTransformAxisScale(mesh) {
    if (!mesh.userData.transformBaseScale) {
        mesh.userData.transformBaseScale = mesh.scale.clone();
    }

    const baseScale = mesh.userData.transformBaseScale;
    const axisScale = getTransformAxisScale(mesh);
    mesh.scale.set(
        baseScale.x * axisScale.x,
        baseScale.y * axisScale.y,
        baseScale.z * axisScale.z
    );
}

function syncBridgeZPositionAndRadius() {
    if (bridgeCylinders.length === 0) return;

    const isPlateEnabled = plateToggle ? plateToggle.checked : false;
    const targetZ = isPlateEnabled ? (currentTextDepth / 2) + 0.01 : 0;

    bridgeCylinders.forEach((item) => {
        if (item.userData.type === 'keychainRing') {
            applyTransformAxisScale(item);
            return;
        }

        if (!item.userData.userZMoved) {
            item.position.z = targetZ;
        }

        if (item.userData.isBridge) {
            const radius = item.userData.baseRadius || currentBridgeRadius;
            const length = item.userData.baseLength * currentScale;

            item.geometry.dispose();
            const newGeo = new THREE.CylinderGeometry(radius, radius, length, 16);
            newGeo.rotateZ(Math.PI / 2);
            item.geometry = newGeo;
            item.userData.transformBaseDimensions = {
                x: length,
                y: radius * 2,
                z: radius * 2
            };
            applyTransformAxisScale(item);
        } else if (item.userData.isCustomObj) {
            updateCustomObjectScale(item);
        }
    });

    updateKeychainPosition();
    if (selectedBoxHelper) selectedBoxHelper.update();
}

function selectBridge(mesh) {
    if (selectedBoxHelper) {
        scene.remove(selectedBoxHelper);
        selectedBoxHelper.geometry.dispose();
        selectedBoxHelper = null;
    }

    selectedBridge = mesh;
    const deleteBtn = document.getElementById('deleteBridgeBtn');

    if (selectedBridge) {
        selectedBoxHelper = new THREE.BoxHelper(selectedBridge, 0x00ffff);
        scene.add(selectedBoxHelper);

        const isDeletable = (selectedBridge !== currentTextMesh && selectedBridge !== currentPlateMesh);
        if (deleteBtn) deleteBtn.disabled = !isDeletable;

        if (selectedBridge.userData.type === 'keychainRing') {
            const tubeInput = document.getElementById('ringTubeDiameterInput');
            const tubeValue = document.getElementById('ringTubeDiameterValue');
            if (tubeInput) {
                const currentDiameter = (selectedBridge.userData.tubeRadius || currentRingTubeRadius) * 2;
                tubeInput.value = currentDiameter;
                if (tubeValue) tubeValue.textContent = `${currentDiameter.toFixed(1)}mm`;
            }
        } else if (selectedBridge.userData.isBridge) {
            const lengthInput = document.getElementById('bridgeLengthInput');
            const lengthValue = document.getElementById('bridgeLengthValue');
            if (lengthInput && selectedBridge.userData.baseLength) {
                lengthInput.value = selectedBridge.userData.baseLength;
                if (lengthValue) lengthValue.textContent = `${selectedBridge.userData.baseLength.toFixed(1)}mm`;
            }

            const radiusInput = document.getElementById('bridgeRadiusInput');
            const radiusValue = document.getElementById('bridgeRadiusValue');
            if (radiusInput && selectedBridge.userData.baseRadius) {
                const diameter = selectedBridge.userData.baseRadius * 2;
                radiusInput.value = diameter;
                if (radiusValue) radiusValue.textContent = `${diameter.toFixed(1)}mm`;
            }
        } else if (selectedBridge.userData.isCustomObj) {
            const objScaleInput = document.getElementById('objScaleInput');
            const objScaleValue = document.getElementById('objScaleValue');
            if (objScaleInput && selectedBridge.userData.baseScale) {
                objScaleInput.value = selectedBridge.userData.baseScale;
                if (objScaleValue) objScaleValue.textContent = `${selectedBridge.userData.baseScale.toFixed(1)}x`;
            }

            const objDepthInput = document.getElementById('objDepthInput');
            const objDepthValue = document.getElementById('objDepthValue');
            if (objDepthInput && selectedBridge.userData.baseDepth) {
                objDepthInput.value = selectedBridge.userData.baseDepth;
                if (objDepthValue) objDepthValue.textContent = `${selectedBridge.userData.baseDepth.toFixed(1)}mm`;
            }
        }
    } else {
        if (deleteBtn) deleteBtn.disabled = true;
    }
    syncFloatingTransformPanel(selectedBridge);
    updateUnselectedObjectOpacity();
}

function syncFloatingTransformPanel(mesh) {
    const panel = document.getElementById('transformFloatingPanel');
    if (!panel) return;

    const isMovable = mesh && mesh !== currentTextMesh && mesh !== currentPlateMesh;

    if (!isMovable) {
        panel.classList.add('hidden');
        return;
    }

    panel.classList.remove('hidden');
    if (!mesh.userData.isCustomObj && !mesh.userData.transformBaseScale) {
        mesh.userData.transformBaseScale = mesh.scale.clone();
    }

    const posXInput = document.getElementById('partPosXInput');
    const posYInput = document.getElementById('partPosYInput');
    const posZInput = document.getElementById('partPosZInput');
    const rotXInput = document.getElementById('partRotXInput');
    const rotYInput = document.getElementById('partRotYInput');
    const rotZInput = document.getElementById('partRotZInput');
    const sizeXInput = document.getElementById('partSizeXInput');
    const sizeYInput = document.getElementById('partSizeYInput');
    const sizeZInput = document.getElementById('partSizeZInput');

    const posXVal = document.getElementById('partPosXValue');
    const posYVal = document.getElementById('partPosYValue');
    const posZVal = document.getElementById('partPosZValue');
    const rotXVal = document.getElementById('partRotXValue');
    const rotYVal = document.getElementById('partRotYValue');
    const rotZVal = document.getElementById('partRotZValue');
    const sizeXVal = document.getElementById('partSizeXValue');
    const sizeYVal = document.getElementById('partSizeYValue');
    const sizeZVal = document.getElementById('partSizeZValue');
    const nameLabel = document.getElementById('selectedPartName');
    const axisScale = getTransformAxisScale(mesh);
    const baseDimensions = getTransformBaseDimensions(mesh);

    [
        [sizeXInput, baseDimensions.x * axisScale.x, baseDimensions.x],
        [sizeYInput, baseDimensions.y * axisScale.y, baseDimensions.y],
        [sizeZInput, baseDimensions.z * axisScale.z, baseDimensions.z]
    ].forEach(([input, size, baseSize]) => {
        if (!input) return;
        input.min = String(Math.max(0.01, baseSize * 0.1));
        input.max = String(Math.max(baseSize * 3, baseSize + 0.1));
        input.step = '0.1';
        input.value = size;
    });

    const rotXDeg = Math.round(THREE.MathUtils.radToDeg(mesh.rotation.x));
    const rotYDeg = Math.round(THREE.MathUtils.radToDeg(mesh.rotation.y));
    const rotZDeg = Math.round(THREE.MathUtils.radToDeg(mesh.rotation.z));

    if (posXInput) posXInput.value = mesh.position.x;
    if (posYInput) posYInput.value = mesh.position.y;
    if (posZInput) posZInput.value = mesh.position.z;
    if (rotXInput) rotXInput.value = rotXDeg;
    if (rotYInput) rotYInput.value = rotYDeg;
    if (rotZInput) rotZInput.value = rotZDeg;
    if (posXVal) posXVal.textContent = `${mesh.position.x.toFixed(1)}mm`;
    if (posYVal) posYVal.textContent = `${mesh.position.y.toFixed(1)}mm`;
    if (posZVal) posZVal.textContent = `${mesh.position.z.toFixed(1)}mm`;
    if (rotXVal) rotXVal.textContent = `${rotXDeg}°`;
    if (rotYVal) rotYVal.textContent = `${rotYDeg}°`;
    if (rotZVal) rotZVal.textContent = `${rotZDeg}°`;
    if (sizeXVal) sizeXVal.textContent = formatMillimeters(baseDimensions.x * axisScale.x);
    if (sizeYVal) sizeYVal.textContent = formatMillimeters(baseDimensions.y * axisScale.y);
    if (sizeZVal) sizeZVal.textContent = formatMillimeters(baseDimensions.z * axisScale.z);

    if (nameLabel) {
        if (mesh.userData.type === 'keychainRing') nameLabel.textContent = 'キーチェーン穴';
        else if (mesh.userData.isBridge) nameLabel.textContent = 'ブリッジ円柱';
        else if (mesh.userData.isCustomObj) nameLabel.textContent = mesh.userData.sourceName || '追加3Dパーツ';
        else nameLabel.textContent = 'パーツ';
    }
    renderPartLists();
}

function renderPartLists() {
    const currentList = document.getElementById('currentPartList');
    const addedList = document.getElementById('addedPartList');
    const currentCount = document.getElementById('currentPartCount');
    const addedCount = document.getElementById('addedPartCount');
    if (!currentList || !addedList) return;

    const currentParts = [];
    if (currentTextMesh) currentParts.push({ mesh: currentTextMesh, name: '文字' });
    if (currentPlateMesh) currentParts.push({ mesh: currentPlateMesh, name: '土台プレート' });

    bridgeCylinders.forEach((mesh, index) => {
        if (mesh.userData.isCustomObj) return;
        const sameTypeIndex = bridgeCylinders
            .slice(0, index + 1)
            .filter((part) => part.userData.type === mesh.userData.type
                && part.userData.isBridge === mesh.userData.isBridge
                && !part.userData.isCustomObj).length;
        const name = mesh.userData.type === 'keychainRing'
            ? `キーチェーン穴 ${sameTypeIndex}`
            : `ブリッジ円柱 ${sameTypeIndex}`;
        currentParts.push({ mesh, name });
    });

    const addedParts = customObjects.map((mesh) => ({
        mesh,
        name: mesh.userData.sourceName || '追加3Dパーツ'
    }));

    const appendItems = (container, parts) => {
        container.replaceChildren();
        if (parts.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'part-list-empty';
            empty.textContent = 'パーツはありません';
            container.appendChild(empty);
            return;
        }

        parts.forEach(({ mesh, name }) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'part-list-item';
            button.classList.toggle('is-selected', mesh === selectedBridge);
            button.setAttribute('aria-pressed', String(mesh === selectedBridge));

            const nameEl = document.createElement('span');
            nameEl.className = 'part-list-item-name';
            nameEl.textContent = name;
            const typeEl = document.createElement('span');
            typeEl.className = 'part-list-item-type';
            typeEl.textContent = mesh.userData.isCustomObj
                ? (name.toLowerCase().endsWith('.3mf') ? '3MF' : 'STL')
                : name === '文字' || name === '土台プレート' ? '基本' : 'パーツ';

            button.append(nameEl, typeEl);
            button.addEventListener('click', () => selectBridge(mesh));
            container.appendChild(button);
        });
    };

    appendItems(currentList, currentParts);
    appendItems(addedList, addedParts);
    if (currentCount) currentCount.textContent = String(currentParts.length);
    if (addedCount) addedCount.textContent = String(addedParts.length);
}

function deleteSelectedBridge() {
    if (!selectedBridge) return;
    if (selectedBridge === currentTextMesh || selectedBridge === currentPlateMesh) return;

    if (selectedBoxHelper) {
        scene.remove(selectedBoxHelper);
        selectedBoxHelper.geometry.dispose();
        selectedBoxHelper = null;
    }

    scene.remove(selectedBridge);
    if (selectedBridge.geometry) selectedBridge.geometry.dispose();
    if (selectedBridge.material) selectedBridge.material.dispose();

    bridgeCylinders = bridgeCylinders.filter(item => item !== selectedBridge);
    customObjects = customObjects.filter(item => item !== selectedBridge);

    selectBridge(null);
    updateDimensionsUI();
}

// ==========================================
// 6. 3Dオブジェクト選択ブロック（クリック選択専用）
// ==========================================
function onPointerDown(event) {
    // フローティングパネル上の操作は3Dクリック判定から除外
    if (event.target.closest('#transformFloatingPanel')) {
        return;
    }

    const container = document.getElementById('canvas-container');
    if (!container) return;

    const rect = container.getBoundingClientRect();
    if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
    ) {
        return;
    }

    mouse.x = ((event.clientX - rect.left) / container.clientWidth) * 2 - 1;
    mouse.y = -((event.clientY - rect.top) / container.clientHeight) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);

    const selectableObjects = [...bridgeCylinders];
    if (currentTextMesh) selectableObjects.push(currentTextMesh);
    if (currentPlateMesh) selectableObjects.push(currentPlateMesh);

    const intersects = raycaster.intersectObjects(selectableObjects, true);

    if (intersects.length > 0) {
        let hitObj = intersects[0].object;

        while (
            hitObj.parent &&
            hitObj.parent !== scene &&
            !hitObj.userData.isBridgeOrPart &&
            !hitObj.userData.isBridge &&
            !hitObj.userData.isCustomObj
        ) {
            hitObj = hitObj.parent;
        }

        selectBridge(hitObj);
    } else {
        selectBridge(null);
    }
}

function initDragControls() {
    const container = document.getElementById('canvas-container');
    if (!container) return;
    container.addEventListener('pointerdown', onPointerDown, false);
}

// ==========================================
// 7. 寸法計算 ＆ 位置自動調整 ＆ UIイベントブロック
// ==========================================

function updateDimensionsUI() {
    const displayEl = document.getElementById('dimensionDisplay');
    if (!displayEl) return;

    if (!currentTextMesh && !currentPlateMesh && (!bridgeCylinders || bridgeCylinders.length === 0)) {
        displayEl.textContent = '0.0 × 0.0 × 0.0 mm';
        return;
    }

    const fullBox = new THREE.Box3();
    const baseBox = new THREE.Box3();

    let hasFull = false;
    let hasBase = false;

    const addMeshToBox = (mesh, isBase = false) => {
        if (!mesh) return;

        mesh.updateMatrixWorld(true);
        const meshBox = new THREE.Box3().setFromObject(mesh);

        if (!hasFull) {
            fullBox.copy(meshBox);
            hasFull = true;
        } else {
            fullBox.union(meshBox);
        }

        if (isBase) {
            if (!hasBase) {
                baseBox.copy(meshBox);
                hasBase = true;
            } else {
                baseBox.union(meshBox);
            }
        }
    };

    addMeshToBox(currentTextMesh, true);
    addMeshToBox(currentPlateMesh, true);

    if (Array.isArray(bridgeCylinders)) {
        bridgeCylinders.forEach((obj) => addMeshToBox(obj, false));
    }

    const fullSize = new THREE.Vector3();
    const baseSize = new THREE.Vector3();

    if (hasFull) fullBox.getSize(fullSize);
    if (hasBase) baseBox.getSize(baseSize);

    const fullX = fullSize.x.toFixed(1);
    const fullY = fullSize.y.toFixed(1);
    const fullZ = fullSize.z.toFixed(1);

    const baseX = baseSize.x.toFixed(1);
    const baseY = baseSize.y.toFixed(1);
    const baseZ = baseSize.z.toFixed(1);

    displayEl.innerHTML =
        '全体: ' + fullX + ' × ' + fullY + ' × ' + fullZ + ' mm' + '<br>' +
        'プレート: ' + baseX + ' × ' + baseY + ' × ' + baseZ + ' mm';
}

function updateKeychainPosition() {
    const targetMesh = currentPlateMesh || currentTextMesh;
    if (!targetMesh) return;

    if (!bridgeCylinders || bridgeCylinders.length === 0) return;

    targetMesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(targetMesh);

    bridgeCylinders.forEach((ring) => {
        if (ring.userData && ring.userData.type === 'keychainRing') {
            applyTransformAxisScale(ring);

            if (!ring.userData.userMoved) {
                const outerRadius = 5.0;
                const tubeRadius = ring.userData.tubeRadius || currentRingTubeRadius;
                const torusRadius = outerRadius - tubeRadius;

                const overlapAmount = tubeRadius * 1.2;
                const ringCenterX = box.min.x - (torusRadius - overlapAmount);

                ring.position.x = ringCenterX;
                ring.position.y = (box.max.y + box.min.y) / 2;
                ring.position.z = (box.max.z + box.min.z) / 2;
            }
        }
    });

    if (selectedBoxHelper) selectedBoxHelper.update();
}

function initUIEvents() {
    const addColorBtn = document.getElementById('addColorBtn');
    const colorHexInput = document.getElementById('colorHexInput');

    if (addColorBtn && colorHexInput) {
        addColorBtn.addEventListener('click', () => {
            const hexColor = colorHexInput.value.trim().toUpperCase();

            if (!/^#[0-9A-F]{6}$/.test(hexColor)) {
                showDaisyToast(
                    '正しいHEXカラーを入力してください。',
                    'warning'
                );
                return;
            }

            addColorToPalette(hexColor);
        });
    }

    // ==========================================
    // 3Dレビュー設定
    // ==========================================

    // グリッド表示
    const showGridToggle = document.getElementById('showGridToggle');
    if (showGridToggle) {
        showGridToggle.addEventListener('change', (e) => {
            if (gridHelper) {
                gridHelper.visible = e.target.checked;
            }
        });
    }

    // グリッド間隔
    const gridSizeBtn = document.getElementById('gridSizeDropdownBtn');
    const gridSizeMenu = document.getElementById('gridSizeDropdownMenu');
    const selectedGridSizeLabel = document.getElementById('selectedGridSizeLabel');

    if (gridSizeBtn && gridSizeMenu && selectedGridSizeLabel) {
        gridSizeMenu.querySelectorAll('a[data-value]').forEach((item) => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                gridSize = Number(item.dataset.value);
                selectedGridSizeLabel.textContent = item.textContent.trim();
                updateGridSize();

                setTimeout(() => {
                    item.blur();
                    gridSizeBtn.blur();
                    document.activeElement?.blur();
                }, 0);
            });
        });
    }

    // グリッド平面
    const gridPlaneBtn = document.getElementById('gridPlaneDropdownBtn');
    const gridPlaneMenu = document.getElementById('gridPlaneDropdownMenu');
    const selectedGridPlaneLabel = document.getElementById('selectedGridPlaneLabel');

    if (gridPlaneBtn && gridPlaneMenu && selectedGridPlaneLabel) {
        gridPlaneMenu.querySelectorAll('a[data-value]').forEach((item) => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                gridPlane = item.dataset.value;
                selectedGridPlaneLabel.textContent = item.textContent.trim();
                updateGridPlane();

                setTimeout(() => {
                    item.blur();
                    gridPlaneBtn.blur();
                    document.activeElement?.blur();
                }, 0);
            });
        });
    }

    // 背景
    const backgroundBtn = document.getElementById('backgroundDropdownBtn');
    const backgroundMenu = document.getElementById('backgroundDropdownMenu');
    const selectedBackgroundLabel = document.getElementById('selectedBackgroundLabel');

    if (backgroundBtn && backgroundMenu && selectedBackgroundLabel) {
        backgroundMenu.querySelectorAll('a[data-value]').forEach((item) => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                const value = item.dataset.value;
                selectedBackgroundLabel.textContent = item.textContent.trim();

                if (scene) {
                    if (value === 'dark') scene.background = new THREE.Color(0x1a1a1a);
                    if (value === 'gray') scene.background = new THREE.Color(0x303030);
                    if (value === 'light') scene.background = new THREE.Color(0xe8e8e8);
                }

                setTimeout(() => {
                    item.blur();
                    backgroundBtn.blur();
                    document.activeElement?.blur();
                }, 0);
            });
        });
    }

    // 半透明
    const dimToggle = document.getElementById('dimUnselectedObjects');
    if (dimToggle) {
        dimToggle.addEventListener('change', (e) => {
            dimUnselectedObjects = e.target.checked;
            updateUnselectedObjectOpacity();
        });
    }

    // ワイヤーフレーム
    const wireframeToggle = document.getElementById('showWireframeToggle');
    if (wireframeToggle) {
        wireframeToggle.addEventListener('change', (e) => {
            showWireframe = e.target.checked;
            updateWireframe();
        });
    }

    // 輪郭表示
    const outlineToggle = document.getElementById('showOutlineToggle');
    if (outlineToggle) {
        outlineToggle.addEventListener('change', (e) => {
            showOutline = e.target.checked;
            if (selectedBoxHelper) {
                selectedBoxHelper.visible = showOutline;
            }
        });
    }

    // 影
    const shadowToggle = document.getElementById('showShadowToggle');
    if (shadowToggle) {
        shadowToggle.addEventListener('change', (e) => {
            showShadow = e.target.checked;
            if (renderer) renderer.shadowMap.enabled = showShadow;
            if (dirLight) dirLight.castShadow = showShadow;
        });
    }

    // ライティング
    const lightInput = document.getElementById('reviewLightInput');
    const lightValue = document.getElementById('reviewLightValue');
    if (lightInput) {
        lightInput.addEventListener('input', (e) => {
            reviewLightIntensity = Number(e.target.value);
            if (lightValue) lightValue.textContent = `${Math.round(reviewLightIntensity * 100)}%`;
            if (ambientLight) ambientLight.intensity = 0.7 * reviewLightIntensity;
            if (dirLight) dirLight.intensity = 1.2 * reviewLightIntensity;
        });
    }

    // 影の強さ
    const shadowInput = document.getElementById('reviewShadowInput');
    const shadowValue = document.getElementById('reviewShadowValue');
    if (shadowInput) {
        shadowInput.addEventListener('input', (e) => {
            reviewShadowStrength = Number(e.target.value);
            if (shadowValue) shadowValue.textContent = `${Math.round(reviewShadowStrength * 100)}%`;
            if (dirLight) {
                dirLight.intensity = 1.2 * reviewLightIntensity * (0.5 + reviewShadowStrength * 0.5);
            }
        });
    }

    const graphicsQualityBtn = document.getElementById('graphicsQualityDropdownBtn');
    const graphicsQualityMenu = document.getElementById('graphicsQualityDropdownMenu');
    const selectedGraphicsQualityLabel = document.getElementById('selectedGraphicsQualityLabel');

    if (graphicsQualityBtn && graphicsQualityMenu && selectedGraphicsQualityLabel) {
        graphicsQualityMenu.querySelectorAll('a[data-value]').forEach((item) => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                graphicsQuality = item.dataset.value;
                selectedGraphicsQualityLabel.textContent = item.textContent.trim();
                applyGraphicsQuality();

                setTimeout(() => {
                    item.blur();
                    graphicsQualityBtn.blur();
                    document.activeElement?.blur();
                }, 0);
            });
        });
    }

    // ==========================================
    // 書き出し設定：精度ドロップダウン
    // ==========================================
    const exportMeshQualityBtn = document.getElementById('exportMeshQualityBtn');
    const exportMeshQualityMenu = document.getElementById('exportMeshQualityMenu');
    const selectedMeshQualityLabel = document.getElementById('selectedMeshQualityLabel');

    if (exportMeshQualityBtn && exportMeshQualityMenu && selectedMeshQualityLabel) {
        exportMeshQualityMenu.querySelectorAll('a[data-value]').forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                selectedMeshQualityLabel.textContent = item.textContent.trim();

                setTimeout(() => {
                    item.blur();
                    exportMeshQualityBtn.blur();
                    document.activeElement?.blur();
                }, 0);
            });
        });
    }

    const exportToleranceBtn = document.getElementById('exportToleranceBtn');
    const exportToleranceMenu = document.getElementById('exportToleranceMenu');
    const selectedToleranceLabel = document.getElementById('selectedToleranceLabel');

    if (exportToleranceBtn && exportToleranceMenu && selectedToleranceLabel) {
        exportToleranceMenu.querySelectorAll('a[data-value]').forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                selectedToleranceLabel.textContent = item.textContent.trim();

                setTimeout(() => {
                    item.blur();
                    exportToleranceBtn.blur();
                    document.activeElement?.blur();
                }, 0);
            });
        });
    }

    const exportStlFormatBtn = document.getElementById('exportStlFormatBtn');
    const exportStlFormatMenu = document.getElementById('exportStlFormatMenu');
    const selectedStlFormatLabel = document.getElementById('selectedStlFormatLabel');

    if (exportStlFormatBtn && exportStlFormatMenu && selectedStlFormatLabel) {
        exportStlFormatMenu.querySelectorAll('a[data-value]').forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                selectedStlFormatLabel.textContent = item.textContent.trim();

                setTimeout(() => {
                    item.blur();
                    exportStlFormatBtn.blur();
                    document.activeElement?.blur();
                }, 0);
            });
        });
    }

    // ==========================================
    // 書き出し設定・モーダル
    // ==========================================
    const openExportBtn = document.getElementById('openExportBtn');
    const exportWarningModal = document.getElementById('exportWarningModal');
    const exportWarningContainer = document.getElementById('exportWarningContainer');
    const cancelExportBtn = document.getElementById('cancelExportBtn');
    const continueExportBtn = document.getElementById('continueExportBtn');
    const exportFormatModal = document.getElementById('exportFormatModal');
    const closeExportFormatBtn = document.getElementById('closeExportFormatBtn');
    const backExportWarningBtn = document.getElementById('backExportWarningBtn');
    const exportStlBtn = document.getElementById('exportStlBtn');
    const export3mfBtn = document.getElementById('export3mfBtn');
    const resetExportSettingsBtn = document.getElementById('resetExportSettingsBtn');

    // 出力設定
    const exportMergeParts = document.getElementById('exportMergeParts');
    const exportHiddenObjects = document.getElementById('exportHiddenObjects');
    const exportCenterModel = document.getElementById('exportCenterModel');
    const exportKeepObjects = document.getElementById('exportKeepObjects');
    const exportIncludeMaterials = document.getElementById('exportIncludeMaterials');
    const exportKeepTransform = document.getElementById('exportKeepTransform');

    if (openExportBtn && exportWarningModal) {
        openExportBtn.addEventListener('click', () => {
            const isPlateEnabled = plateToggle ? plateToggle.checked : false;
            const hasBridges = Array.isArray(bridgeCylinders) && bridgeCylinders.length > 0;

            if (!isPlateEnabled && !hasBridges) {
                exportWarningContainer?.classList.remove('hidden');
            } else {
                exportWarningContainer?.classList.add('hidden');
            }

            exportWarningModal.showModal();
        });
    }

    if (cancelExportBtn && exportWarningModal) {
        cancelExportBtn.addEventListener('click', () => {
            exportWarningModal.close();
        });
    }

    if (continueExportBtn && exportWarningModal && exportFormatModal) {
        continueExportBtn.addEventListener('click', () => {
            exportWarningModal.close();
            exportFormatModal.showModal();
        });
    }

    if (closeExportFormatBtn && exportFormatModal) {
        closeExportFormatBtn.addEventListener('click', () => {
            exportFormatModal.close();
        });
    }

    if (backExportWarningBtn && exportFormatModal && exportWarningModal) {
        backExportWarningBtn.addEventListener('click', () => {
            exportFormatModal.close();
            exportWarningModal.showModal();
        });
    }

    if (exportStlBtn && exportFormatModal) {
        exportStlBtn.addEventListener('click', () => {
            exportFormatModal.close();
            exportModel('stl');
        });
    }

    if (export3mfBtn && exportFormatModal) {
        export3mfBtn.addEventListener('click', () => {
            exportFormatModal.close();
            exportModel('3mf');
        });
    }

    if (resetExportSettingsBtn) {
        resetExportSettingsBtn.addEventListener('click', () => {
            if (exportMergeParts) exportMergeParts.checked = true;
            if (exportHiddenObjects) exportHiddenObjects.checked = false;
            if (exportCenterModel) exportCenterModel.checked = true;
            if (selectedMeshQualityLabel) selectedMeshQualityLabel.textContent = '標準';
            if (selectedToleranceLabel) selectedToleranceLabel.textContent = '自動';
            if (selectedStlFormatLabel) selectedStlFormatLabel.textContent = 'Binary';
            if (exportKeepObjects) exportKeepObjects.checked = true;
            if (exportIncludeMaterials) exportIncludeMaterials.checked = true;
            if (exportKeepTransform) exportKeepTransform.checked = true;

            showDaisyToast('おすすめの出力設定に戻しました。', 'success');
        });
    }

    loadColorPalette();
}

// ==========================================
// 8. 描画・出力ブロック（イベント ＆ 3MF / STL書き出し）
// ==========================================

function onWindowResize() {
    const container = document.getElementById('canvas-container');
    if (!container) return;

    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();

    renderer.setSize(container.clientWidth, container.clientHeight);
}

function animate() {
    requestAnimationFrame(animate);
    if (controls) controls.update();
    if (renderer && scene && camera) renderer.render(scene, camera);
}

function exportModel(format = 'stl') {
    const exportGroup = new THREE.Group();

    if (currentTextMesh) exportGroup.add(currentTextMesh.clone());
    if (currentPlateMesh) exportGroup.add(currentPlateMesh.clone());

    if (Array.isArray(bridgeCylinders)) {
        bridgeCylinders.forEach((obj) => {
            exportGroup.add(obj.clone());
        });
    }

    if (exportGroup.children.length === 0) {
        showDaisyToast('出力対象のオブジェクトがありません。', 'warning');
        return;
    }

    exportGroup.updateMatrixWorld(true);

    const textVal = textInput ? textInput.value.trim() : '3d_model';
    const baseName = textVal || 'model';

    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');

    const timeStamp = year + '-' + month + '-' + day + '_' + hours + '-' + minutes;

    if (format === '3mf') {
        const ThreeMFExporterClass = (typeof THREE !== 'undefined' && THREE['3MFExporter'])
            ? THREE['3MFExporter']
            : (typeof window['3MFExporter'] !== 'undefined' ? window['3MFExporter'] : null);

        if (!ThreeMFExporterClass) {
            showDaisyToast('3MFライブラリが読み込まれていません。lib/3MFExporter.js を確認してください。', 'warning');
            return;
        }

        try {
            const exporter = new ThreeMFExporterClass();
            Promise.resolve(exporter.parse(exportGroup)).then((result) => {
                const blob = new Blob([result], { type: 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml' });

                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = baseName + '_' + timeStamp + '.3mf';
                link.click();

                URL.revokeObjectURL(link.href);
                showDaisyToast('3MFファイルを書き出しました！', 'success');
            }).catch((err) => {
                console.error('3MF書き出しエラー:', err);
                showDaisyToast('3MFの書き出しに失敗しました。', 'error');
            });
        } catch (err) {
            console.error('3MF初期化エラー:', err);
            showDaisyToast('3MFの初期化に失敗しました。', 'error');
        }

    } else {
        const STLExporterClass = (typeof THREE !== 'undefined' && THREE.STLExporter)
            ? THREE.STLExporter
            : (typeof STLExporter !== 'undefined' ? STLExporter : null);

        if (!STLExporterClass) {
            showDaisyToast('STLExporterライブラリが読み込まれていません。', 'error');
            return;
        }

        try {
            const exporter = new STLExporterClass();
            const result = exporter.parse(exportGroup, { binary: true });

            const blob = new Blob([result], { type: 'application/octet-stream' });
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = baseName + '_' + timeStamp + '.stl';
            link.click();

            URL.revokeObjectURL(link.href);
            showDaisyToast('STLファイルを書き出しました！', 'success');
        } catch (err) {
            console.error('STL書き出しエラー:', err);
            showDaisyToast('STLの書き出しに失敗しました。', 'error');
        }
    }
}

function exportToSTL() {
    exportModel('stl');
}

document.addEventListener('DOMContentLoaded', () => {
    if (typeof init === 'function') {
        init();
    }

    initUIEvents();
    initSidePanelTabs();
    renderPartLists();
});

// ==========================================
// 9. チュートリアル機能ブロック (Driver.js) ＆ フォントメニュー
// ==========================================
const registeredFontFaces = new Set();

function registerFontFaceFromPath(fontData, index) {
    if (!fontData) return '';

    let familyName = '';
    if (fontData.cssFont && fontData.cssFont !== 'sans-serif') {
        familyName = fontData.cssFont.replace(/'/g, '').split(',')[0].trim();
    } else if (fontData.path) {
        const base = fontData.path.split('/').pop().replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '');
        familyName = base ? `DynamicFont_${base}` : `DynamicFont_${index}`;
    }

    if (familyName && fontData.path && !registeredFontFaces.has(familyName)) {
        registeredFontFaces.add(familyName);
        const styleEl = document.createElement('style');
        styleEl.textContent = `
            @font-face {
                font-family: '${familyName}';
                src: url('${fontData.path}');
                font-display: swap;
            }
        `;
        document.head.appendChild(styleEl);
    }

    return familyName;
}

async function initFontMenu() {
    let fontList = [];

    try {
        const response = await fetch('fonts/fonts.json');
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        fontList = await response.json();
    } catch (error) {
        console.error('fonts.json の読み込みに失敗しました:', error);
        return;
    }

    const applyFontToElement = (element, fontData, index) => {
        if (!element || !fontData) return;

        const familyName = registerFontFaceFromPath(fontData, index);

        if (familyName) {
            element.style.setProperty(
                'font-family',
                `'${familyName}', sans-serif`,
                'important'
            );
        }
    };

    if (dropdownMenu) {
        dropdownMenu.innerHTML = '';

        fontList.forEach((font, index) => {
            const li = document.createElement('li');
            const a = document.createElement('a');

            a.textContent = font.name;
            applyFontToElement(a, font, index);

            a.addEventListener('click', () => {
                if (selectedFontLabel) {
                    selectedFontLabel.textContent = font.name;
                    applyFontToElement(selectedFontLabel, font, index);
                }

                if (fontPreviewText) {
                    applyFontToElement(fontPreviewText, font, index);
                }

                loadAndApplyFont(font.path);

                if (document.activeElement instanceof HTMLElement) {
                    document.activeElement.blur();
                }
            });

            li.appendChild(a);
            dropdownMenu.appendChild(li);
        });
    }

    if (fontList.length > 0) {
        const defaultFont = fontList[0];
        loadAndApplyFont(defaultFont.path);

        if (selectedFontLabel) {
            selectedFontLabel.textContent = defaultFont.name;
            applyFontToElement(selectedFontLabel, defaultFont, 0);
        }

        if (fontPreviewText) {
            applyFontToElement(fontPreviewText, defaultFont, 0);
        }
    }
}

function initDriverGuide() {
    if (typeof window.driver === 'undefined' || !window.driver.js) {
        console.warn('Driver.js ライブラリが読み込まれていません。');
        return;
    }

    const driver = window.driver.js.driver;

    const driverObj = driver({
        showProgress: true,
        animate: true,
        doneBtnText: '完了',
        nextBtnText: '次へ',
        prevBtnText: '戻る',
        steps: [
            {
                element: '#startGuideBtn',
                popover: {
                    title: '3Dネームプレート作成へようこそ！',
                    description: '<p>3Dモデルを作成して3Dファイルとして保存するまでの基本的な使い方を順番にご案内します。</p><br>基本的にこのツールで使う3DファイルはSTLファイルです。STLファイルは3Dプリンターで印刷するための標準的な3Dデータ形式です。</br>',
                    nextBtnText: '説明を開始する。',
                }
            },
            {
                element: '#canvas-container',
                popover: {
                    title: '1. 3Dレビュー',
                    description: '3Dモデルのプレビューを確認できます。マウス操作でカメラの回転・拡大・縮小・平行移動が可能です。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '.side-tab-btn',
                onHighlightStarted: () => {
                    openGuideTab('text');
                },
                popover: {
                    title: 'タブバー',
                    description: '機能ごとにタブで分かれています。だいたい作成の手順の順に並んでいます。<br>まずは「文字」タブをみてみましょう。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '#inputText',
                popover: {
                    title: '1-1 文字入力',
                    description: 'ここで文字を入力します。改行して複数行にすることもできます。<br>文字を入力すると3Dモデルが自動的に生成されます。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '#fontDropdownBtn',
                popover: {
                    title: '1-2 フォント選択',
                    description: 'フォントを変更できます。フォントによって文字の形が変わります。<br>※フォントによっては日本語に対応していない場合があります。</br>',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '#textAlignment',
                popover: {
                    title: '1-3 文字の配置',
                    description: '文字の配置を変更できます。左寄せ・中央寄せ・右寄せの3種類があります。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '#lineSpacing',
                popover: {
                    title: '1-4 行間',
                    description: '行間を変更できます。値を調整することで文字の間隔を変えることができます。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '.side-tab-btn[data-side-tab="size"]',
                onHighlightStarted: () => {
                    openGuideTab('size');
                },
                popover: {
                    title: 'サイズタブ',
                    description: '次は「サイズ」タブをみてみましょう。ここでは文字やプレートのサイズを変更できます。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '#sizeSettings',
                popover: {
                    title: '2-1 サイズ変更',
                    description: '文字やプレートのサイズを変更できます。スライダーを動かすことによってサイズの変更ができ、完成時の寸法が下に表示されます。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '#colorSettings',
                popover: {
                    title: '2-2 色の設定',
                    description: 'パーツに着色ができます。RGBで色を決定してパレットに追加後、パーツを選択し色を選択することで着色が可能です。<br>※選択した色で印刷するとは限りません。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '#colorPickerButton',
                popover: {
                    title: '2-2-1 色の作成',
                    description: 'ここを押すとRGBで色を調整できる画面が表示されます。表示されたらスライダーを動かしてお好みの色を作ってください。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '#colorPallet',
                popover: {
                    title: '2-2-2 着色',
                    description: 'パレット内の色を押すと選択中のパーツに色がつきます。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '.side-tab-btn[data-side-tab="parts"]',
                onHighlightStarted: () => {
                    openGuideTab('parts');
                },
                popover: {
                    title: 'パーツタブ',
                    description: '次は「パーツ」タブをみてみましょう。ここではパーツの追加や補強ができます。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '#KeychainHole',
                popover: {
                    title: '3-1 キーチェーン',
                    description: 'キーチェーン用のパーツを追加できます。追加したら右上のパネルでお好みの場所に配置してください。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '#BridgeControl',
                popover: {
                    title: '3-2 ブリッジ',
                    description: 'パーツ同士が離れていて浮遊パーツになっている場合につなげるための円柱パーツのための設定です。<br>文字タブのプレートを無効にしていなければ基本は触らなくて平気です。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '#StlControl',
                popover: {
                    title: '3-4 追加パーツ',
                    description: 'デコレーション用のパーツを追加するボタンです。少ないですが星型などのパーツを入れてあります。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '.side-tab-btn[data-side-tab="export"]',
                onHighlightStarted: () => {
                    openGuideTab('export');
                },
                popover: {
                    title: '出力タブ',
                    description: '次は「出力」タブをみてみましょう。ここではパーツの3Dデータの出力ができます。',
                    side: 'right',
                    align: 'center'
                }
            },
            {
                element: '#openExportBtn',
                popover: {
                    title: '4-1 出力',
                    description: '基本的に設定はいじらずそのまま出力で問題ありません。色をつけている場合ファイルの形式は3mfにしてください。',
                    side: 'right',
                    align: 'center'
                }
            }
        ]
    });

    const startGuideBtn = document.getElementById('startGuideBtn');
    if (startGuideBtn) {
        startGuideBtn.addEventListener('click', () => {
            driverObj.drive();
        });
    }
}

function openGuideTab(tabName) {
    const tabButton = document.querySelector(
        `.side-tab-btn[data-side-tab="${tabName}"]`
    );

    if (tabButton) {
        tabButton.click();
    }
}

// ========================================
// DaisyUI RGBカラーピッカー
// ========================================

const colorPickerButton = document.getElementById('colorPickerButton');
const colorPickerModal = document.getElementById('colorPickerModal');

const colorPreview = document.getElementById('colorPreview');
const modalColorPreview = document.getElementById('modalColorPreview');

const colorHexInput = document.getElementById('colorHexInput');
const modalHexInput = document.getElementById('modalHexInput');

const redInput = document.getElementById('redInput');
const greenInput = document.getElementById('greenInput');
const blueInput = document.getElementById('blueInput');

const redValue = document.getElementById('redValue');
const greenValue = document.getElementById('greenValue');
const blueValue = document.getElementById('blueValue');

const cancelColorBtn = document.getElementById('cancelColorBtn');
const applyColorBtn = document.getElementById('applyColorBtn');

// HEX → RGB
function hexToRgb(hex) {
    const value = hex.replace('#', '');

    if (!/^[0-9a-fA-F]{6}$/.test(value)) {
        return null;
    }

    return {
        r: parseInt(value.substring(0, 2), 16),
        g: parseInt(value.substring(2, 4), 16),
        b: parseInt(value.substring(4, 6), 16)
    };
}

// RGB → HEX
function rgbToHex(r, g, b) {
    return '#' + [r, g, b]
        .map(value => Number(value).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase();
}

// プレビュー更新
function updateColorPreview(hex) {
    if (colorPreview) {
        colorPreview.style.backgroundColor = hex;
    }

    if (modalColorPreview) {
        modalColorPreview.style.backgroundColor = hex;
    }
}

// RGBスライダーから色を更新
function updateColorFromRgb() {
    const r = Number(redInput.value);
    const g = Number(greenInput.value);
    const b = Number(blueInput.value);

    const hex = rgbToHex(r, g, b);

    redValue.textContent = r;
    greenValue.textContent = g;
    blueValue.textContent = b;

    modalHexInput.value = hex;

    updateColorPreview(hex);
}

// HEXからRGBを更新
function updateRgbFromHex(hex) {
    const rgb = hexToRgb(hex);

    if (!rgb) {
        return;
    }

    redInput.value = rgb.r;
    greenInput.value = rgb.g;
    blueInput.value = rgb.b;

    redValue.textContent = rgb.r;
    greenValue.textContent = rgb.g;
    blueValue.textContent = rgb.b;

    modalHexInput.value = rgbToHex(rgb.r, rgb.g, rgb.b);

    updateColorPreview(modalHexInput.value);
}

// 色選択画面を開く
if (colorPickerButton) {
    colorPickerButton.addEventListener('click', () => {
        const currentHex = colorHexInput.value || '#00A8FF';

        updateRgbFromHex(currentHex);

        colorPickerModal.showModal();
    });
}

// RGBスライダー
[redInput, greenInput, blueInput].forEach(input => {
    if (input) {
        input.addEventListener('input', updateColorFromRgb);
    }
});

// HEX入力
if (modalHexInput) {
    modalHexInput.addEventListener('input', () => {
        let value = modalHexInput.value.toUpperCase();

        if (!value.startsWith('#')) {
            value = '#' + value;
        }

        modalHexInput.value = value;

        updateRgbFromHex(value);
    });
}

// 適用
if (applyColorBtn) {
    applyColorBtn.addEventListener('click', () => {
        const hex = modalHexInput.value.toUpperCase();

        if (!hexToRgb(hex)) {
            showDaisyToast(
                '正しいHEXカラーを入力してください。',
                'warning'
            );
            return;
        }

        colorHexInput.value = hex;

        updateColorPreview(hex);

        addColorToPalette(hex);

        colorPickerModal.close();
    });
}

// キャンセル
if (cancelColorBtn) {
    cancelColorBtn.addEventListener('click', () => {
        colorPickerModal.close();
    });
}

// 初期表示
if (colorHexInput) {
    updateColorPreview(colorHexInput.value);
}

// =========================================
// 縦型サイドタブ
// =========================================

function initSidePanelTabs() {
    const tabButtons = document.querySelectorAll('.side-tab-btn');
    const tabPanels = document.querySelectorAll('.side-tab-panel');

    if (!tabButtons.length || !tabPanels.length) {
        return;
    }

    tabButtons.forEach(button => {
        button.addEventListener('click', () => {
            const target = button.dataset.sideTab;
            if (!target) return;

            tabButtons.forEach(tab => tab.classList.remove('is-active'));
            button.classList.add('is-active');

            tabPanels.forEach(panel => {
                const panelName = panel.dataset.sidePanel;
                panel.classList.toggle('is-active', panelName === target);
            });
        });
    });
}

// ==========================================
// 選択中以外を半透明にする
// ==========================================
function updateUnselectedObjectOpacity() {
    const objects = [];

    if (currentTextMesh) objects.push(currentTextMesh);
    if (currentPlateMesh) objects.push(currentPlateMesh);

    if (Array.isArray(bridgeCylinders)) {
        objects.push(...bridgeCylinders);
    }

    objects.forEach((object) => {
        if (!object) return;

        const isSelected = object === selectedBridge;

        object.traverse((child) => {
            if (!child.isMesh || !child.material) return;

            const materials = Array.isArray(child.material)
                ? child.material
                : [child.material];

            materials.forEach((material) => {
                if (dimUnselectedObjects && selectedBridge) {
                    material.transparent = !isSelected;
                    material.opacity = isSelected ? 1.0 : 0.25;
                } else {
                    material.transparent = false;
                    material.opacity = 1.0;
                }

                material.needsUpdate = true;
            });
        });
    });
}

function initGrid() {
    if (!scene) return;

    if (gridHelper) {
        scene.remove(gridHelper);
        gridHelper.geometry.dispose();
        gridHelper.material.dispose();
        gridHelper = null;
    }

    gridHelper = new THREE.GridHelper(
        200,
        Math.max(1, Math.round(200 / gridSize)),
        0x666666,
        0x333333
    );

    updateGridPlane();

    gridHelper.position.z = -0.02;

    scene.add(gridHelper);
}

function updateGridPlane() {
    if (!gridHelper) return;

    if (gridPlane === 'xy') {
        // XY平面
        gridHelper.rotation.x = Math.PI / 2;
        gridHelper.rotation.z = 0;
        gridHelper.position.z = -0.02;
    } else {
        // XZ平面
        gridHelper.rotation.x = 0;
        gridHelper.rotation.z = 0;
        gridHelper.position.y = -0.02;
    }
}

function updateGridSize() {
    if (!scene) return;

    initGrid();

    const toggle = document.getElementById('showGridToggle');

    if (toggle && gridHelper) {
        gridHelper.visible = toggle.checked;
    }
}

function updateWireframe() {
    const objects = [];

    if (currentTextMesh) objects.push(currentTextMesh);
    if (currentPlateMesh) objects.push(currentPlateMesh);

    if (Array.isArray(bridgeCylinders)) {
        objects.push(...bridgeCylinders);
    }

    objects.forEach((object) => {
        if (!object) return;

        object.traverse((child) => {
            if (!child.isMesh || !child.material) return;

            const materials = Array.isArray(child.material)
                ? child.material
                : [child.material];

            materials.forEach((material) => {
                material.wireframe = showWireframe;
                material.needsUpdate = true;
            });
        });
    });
}

function applyGraphicsQuality() {
    if (!renderer) return;

    if (graphicsQuality === 'low') {
        renderer.setPixelRatio(1);
        renderer.shadowMap.enabled = showShadow;
    }

    if (graphicsQuality === 'standard') {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
        renderer.shadowMap.enabled = showShadow;
    }

    if (graphicsQuality === 'high') {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.shadowMap.enabled = showShadow;
    }
}
