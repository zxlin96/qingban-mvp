"""Build the app's offline fiber catalog from official TFDA and USDA CSV ZIPs."""
import argparse
import csv
import hashlib
import io
import json
import math
import re
from pathlib import Path
from zipfile import ZipFile

TFDA_CLASSES = {
    "穀物類": "谷薯", "蔬菜類": "蔬菜", "水果類": "水果", "乳品類": "乳制品",
    "蛋類": "蛋类", "魚貝類": "鱼虾水产", "堅果及種子類": "坚果种子",
}

# 通用中文别名只给已核对的样品，保留生熟、品种和加工方法的区别。
TFDA_ALIASES = {
    "A0800101": (["燕麦粒", "生燕麦", "燕麦"], "谷薯", "raw"),
    "A0810101": (["燕麦片"], "谷薯", "prepared"),
    "A0810201": (["即食燕麦片"], "谷薯", "prepared"),
    "A0550601": (["白米饭", "米饭", "白饭", "熟米饭"], "谷薯", "cooked"),
    "B0400401": (["生红薯", "生地瓜", "生红肉甘薯"], "谷薯", "raw"),
    "E5800402": (["西兰花", "生西兰花", "青花菜"], "蔬菜", "raw"),
    "K01001": (["鸡蛋", "生鸡蛋"], "蛋类", "raw"),
    "D08001": (["香蕉", "北蕉"], "水果", "raw"),
    "D3200404": (["去皮富士苹果"], "水果", "raw"),
    "D3200501": (["带皮富士苹果"], "水果", "raw"),
    "D36001": (["橙子", "甜橙", "橙"], "水果", "raw"),
    "E63001": (["生南瓜", "南瓜"], "蔬菜", "raw"),
    "R4700902": (["北豆腐", "老豆腐", "板豆腐", "传统豆腐"], "豆制品", "prepared"),
    "R4701201": (["嫩豆腐", "南豆腐"], "豆制品", "prepared"),
    "R4700401": (["豆腐皮", "豆皮"], "豆制品", "prepared"),
    "H1100101": (["生毛豆仁", "毛豆仁"], "豆制品", "raw"),
    "H1150201": (["无糖豆浆", "无糖豆奶"], "豆制品", "prepared"),
    "R5000101": (["豆浆"], "豆制品", "prepared"),
}

USDA_ALIASES = {
    "Bananas, raw": (["香蕉"], "水果", "raw"),
    "Apples, raw, with skin (Includes foods for USDA's Food Distribution Program)": (["苹果", "带皮苹果"], "水果", "raw"),
    "Apples, raw, without skin": (["去皮苹果"], "水果", "raw"),
    "Broccoli, cooked, boiled, drained, without salt": (["熟西兰花", "水煮西兰花", "西兰花"], "蔬菜", "cooked"),
    "Egg, whole, cooked, hard-boiled": (["水煮鸡蛋", "煮鸡蛋", "鸡蛋"], "蛋类", "cooked"),
    "Sweet potato, cooked, baked in skin, flesh, without salt": (["烤红薯", "烤地瓜"], "谷薯", "cooked"),
    "Sweet potato, cooked, boiled, without skin": (["煮红薯", "熟红薯"], "谷薯", "cooked"),
    "Rice, brown, long-grain, cooked (Includes foods for USDA's Food Distribution Program)": (["糙米饭", "熟糙米"], "谷薯", "cooked"),
    "Carrots, raw": (["生胡萝卜", "胡萝卜"], "蔬菜", "raw"),
    "Carrots, cooked, boiled, drained, without salt": (["熟胡萝卜", "水煮胡萝卜", "胡萝卜"], "蔬菜", "cooked"),
    "Beans, black, mature seeds, cooked, boiled, without salt": (["水煮黑豆", "熟黑豆"], "豆制品", "cooked"),
    "Yogurt, plain, whole milk": (["原味全脂酸奶"], "乳制品", "prepared"),
    "Milk, whole, 3.25% milkfat, without added vitamin A and vitamin D": (["全脂牛奶"], "乳制品", "prepared"),
    "Nuts, almonds": (["杏仁", "巴旦木"], "坚果种子", "raw"),
    "Chicken, broilers or fryers, breast, meat only, cooked, roasted": (["烤鸡胸肉"], "禽肉", "cooked"),
}


def rows(archive, name=None):
    member = next(path for path in archive.namelist()
                  if path.endswith(".csv") and (name is None or path.split("/")[-1] == name))
    with io.TextIOWrapper(archive.open(member), encoding="utf-8-sig", newline="") as text:
        yield from csv.DictReader(text)


def grams(value, ceiling=100):
    try:
        n = float(value)
    except (TypeError, ValueError):
        return None
    return n if math.isfinite(n) and 0 <= n <= ceiling else None


def tfda_form(name, description):
    if re.search(r"樣品狀態\s*[:：]\s*生", description) or "(生)" in name:
        return "raw"
    if re.search(r"樣品狀態\s*[:：]\s*熟", description) or "(熟)" in name:
        return "cooked"
    return "unspecified"


def load_tfda(path):
    foods = {}
    with ZipFile(path) as archive:
        for row in rows(archive):
            if row["分析項"] != "膳食纖維" or row["含量單位"] != "g":
                continue
            fiber = grams(row["每100克含量"])
            if fiber is None:
                continue
            code, name = row["整合編號"], row["樣品名稱"].strip()
            group = TFDA_CLASSES.get(row["食品分類"])
            form = tfda_form(name, row["內容物描述"])
            preferred, group, form = TFDA_ALIASES.get(code, ([], group, form))
            synonyms = [value.strip() for value in re.split(r"[,，、;；]", row["俗名"])
                        if re.fullmatch(r"[\u3400-\u9fffA-Za-z0-9 ]{2,18}", value.strip())]
            # 食藥署原始俗名可解析歧义，但“土豆”在源数据里也可能指花生。
            synonyms = [value for value in synonyms if value != "土豆"]
            aliases = list(dict.fromkeys([*preferred, *synonyms]))
            portion = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*克\s*", row["每單位重"])
            portion_g = grams(portion[1], ceiling=10000) if portion else None
            foods[code] = ["tfda:" + code, name, aliases, group, form, fiber, portion_g or None, preferred]
    if not foods or not TFDA_ALIASES.keys() <= foods.keys():
        raise ValueError("TFDA release is missing referenced sample IDs")
    return list(foods.values())


def load_usda(path):
    foods = {}
    with ZipFile(path) as archive:
        for row in rows(archive, "food.csv"):
            name = row["description"]
            if name in USDA_ALIASES:
                foods[row["fdc_id"]] = (name, USDA_ALIASES[name])
        supplements = []
        used = set()
        for row in rows(archive, "food_nutrient.csv"):
            code = row["fdc_id"]
            if row["nutrient_id"] != "1079" or code not in foods or code in used:
                continue
            fiber = grams(row["amount"])
            if fiber is None:
                continue
            name, (aliases, group, form) = foods[code]
            supplements.append(["usda:" + code, name, aliases, group, form, fiber, None, aliases])
            used.add(code)
    missing = USDA_ALIASES.keys() - {row[1] for row in supplements}
    if missing:
        raise ValueError(f"USDA release is missing reviewed fiber samples: {sorted(missing)}")
    return supplements


def source(path, name, version, url, license_url, license_name):
    return {"name": name, "version": version, "url": url, "license": license_name,
            "licenseUrl": license_url, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tfda", type=Path)
    parser.add_argument("usda", type=Path)
    parser.add_argument("--output", type=Path, default=Path("js/food-catalog-data.js"))
    args = parser.parse_args()
    sources = {
        "tfda": source(args.tfda, "衛生福利部食品藥物管理署 · 食品營養成分資料集", "2026-10-05",
                       "https://data.gov.tw/dataset/8543", "https://data.gov.tw/license", "政府資料開放授權條款第 1 版"),
        "usda": source(args.usda, "USDA FoodData Central · SR Legacy", "2018-04",
                       "https://fdc.nal.usda.gov/download-datasets/", "https://creativecommons.org/publicdomain/zero/1.0/", "CC0 1.0"),
    }
    foods = sorted([*load_tfda(args.tfda), *load_usda(args.usda)])
    dump = lambda data: json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    output = "// Generated by scripts/build-food-catalog.py.\n"
    output += f"export const FOOD_SOURCES = {dump(sources)};\n"
    output += "export const FOOD_ROWS = [\n" + ",\n".join(dump(row) for row in foods) + "\n];\n"
    args.output.write_text(output, encoding="utf-8")
    print(f"{len(foods)} entries, {len(output.encode('utf-8'))} bytes")


if __name__ == "__main__":
    main()
