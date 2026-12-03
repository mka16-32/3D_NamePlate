// ==========================================
// Three.js用 3MF Exporter (スタンドアロン・オフライン対応版)
// ==========================================
(function () {
    class ThreeMFExporter {
        parse(sceneOrGroup) {
            if (typeof JSZip === 'undefined') {
                throw new Error('JSZip ライブラリが見つかりません。lib/jszip.min.js を読み込んでください。');
            }

            const zip = new JSZip();

            // 1. [Content_Types].xml
            const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>`;
            zip.file('[Content_Types].xml', contentTypes);

            // 2. _rels/.rels
            const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>`;
            zip.folder('_rels').file('.rels', rels);

            // 3. メッシュとカラーの解析
            const objects = [];
            sceneOrGroup.traverse((child) => {
                if (child.isMesh && child.geometry) {
                    objects.push(child);
                }
            });

            let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
            xml += `<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">\n`;
            xml += `  <resources>\n`;

            const colorMap = new Map();
            const colors = [];

            objects.forEach((mesh) => {
                let hex = '#00A8FF';
                if (mesh.material && mesh.material.color) {
                    hex = '#' + mesh.material.color.getHexString();
                }
                if (!colorMap.has(hex)) {
                    colorMap.set(hex, colors.length);
                    colors.push(hex);
                }
            });

            if (colors.length > 0) {
                xml += `    <m:colorgroup id="1">\n`;
                colors.forEach((hex) => {
                    xml += `      <m:color color="${hex.toUpperCase()}FF" />\n`;
                });
                xml += `    </m:colorgroup>\n`;
            }

            let objectIdCounter = 2;
            const buildItems = [];

            objects.forEach((mesh) => {
                const objectId = objectIdCounter++;
                buildItems.push(objectId);

                let hex = '#00A8FF';
                if (mesh.material && mesh.material.color) {
                    hex = '#' + mesh.material.color.getHexString();
                }
                const colorIdx = colorMap.get(hex) || 0;

                const geom = mesh.geometry.clone();
                mesh.updateMatrixWorld(true);
                geom.applyMatrix4(mesh.matrixWorld);

                const posAttr = geom.attributes.position;
                if (!posAttr) return;

                xml += `    <object id="${objectId}" type="model">\n`;
                xml += `      <mesh>\n`;
                xml += `        <vertices>\n`;
                for (let i = 0; i < posAttr.count; i++) {
                    xml += `          <vertex x="${posAttr.getX(i).toFixed(4)}" y="${posAttr.getY(i).toFixed(4)}" z="${posAttr.getZ(i).toFixed(4)}" />\n`;
                }
                xml += `        </vertices>\n`;

                xml += `        <triangles>\n`;
                if (geom.index) {
                    const index = geom.index;
                    for (let i = 0; i < index.count; i += 3) {
                        xml += `          <triangle v1="${index.getX(i)}" v2="${index.getX(i + 1)}" v3="${index.getX(i + 2)}" pid="1" p1="${colorIdx}" />\n`;
                    }
                } else {
                    for (let i = 0; i < posAttr.count; i += 3) {
                        xml += `          <triangle v1="${i}" v2="${i + 1}" v3="${i + 2}" pid="1" p1="${colorIdx}" />\n`;
                    }
                }
                xml += `        </triangles>\n`;
                xml += `      </mesh>\n`;
                xml += `    </object>\n`;
                geom.dispose();
            });

            xml += `  </resources>\n`;
            xml += `  <build>\n`;
            buildItems.forEach((id) => {
                xml += `    <item objectid="${id}" />\n`;
            });
            xml += `  </build>\n`;
            xml += `</model>`;

            zip.folder('3D').file('3dmodel.model', xml);

            return zip.generateAsync({ type: 'arraybuffer' });
        }
    }

    if (typeof THREE !== 'undefined') {
        THREE['3MFExporter'] = ThreeMFExporter;
    }
    window['3MFExporter'] = ThreeMFExporter;
})();