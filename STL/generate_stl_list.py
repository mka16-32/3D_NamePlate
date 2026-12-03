from pathlib import Path
import json


# このPythonファイルが入っているフォルダ = stlフォルダ
STL_DIR = Path(__file__).resolve().parent

# 出力するJSON
OUTPUT_FILE = STL_DIR / "stl-list.json"


def generate_stl_list():
    stl_files = []

    # stlフォルダ直下の.stlファイルを取得
    for file in sorted(STL_DIR.iterdir(), key=lambda p: p.name.lower()):
        if not file.is_file():
            continue

        if file.suffix.lower() != ".stl":
            continue

        # 拡張子を除いたファイル名
        name = file.stem

        stl_files.append({
            "name": name,
            "file": f"stl/{file.name}"
        })

    # JSONを書き出す
    with OUTPUT_FILE.open("w", encoding="utf-8") as f:
        json.dump(
            stl_files,
            f,
            ensure_ascii=False,
            indent=4
        )

    print(f"{len(stl_files)}個のSTLを検出しました。")
    print(f"生成: {OUTPUT_FILE}")


if __name__ == "__main__":
    generate_stl_list()