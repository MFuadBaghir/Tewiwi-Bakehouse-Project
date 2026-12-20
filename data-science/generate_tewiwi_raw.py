"""
Generator Raw Dataset Sintetis Capstone Project Asah 2026
Tim A26-CS310 | UMKM: Tewiwi Bakehouse
Use Case: Smart Order, Production & Revenue Monitoring

Output yang dihasilkan (khusus folder data/raw/):
1. data/raw/products_raw.csv
2. data/raw/delivery_schedules_raw.csv
3. data/raw/orders_raw.csv
4. data/raw/order_items_raw.csv
5. data/raw/ingredients_raw.csv
6. data/raw/stock_movements_raw.csv

Catatan:
- Seluruh data transaksi & stok adalah data sintetis (seed=2026) tanpa data pribadi pelanggan (PII).
- Katalog 16 produk (4 SKU Best Seller), harga, hari kirim (Selasa & Jumat), persiapan H-2,
  dan metode kirim mengacu pada Pricelist & form Tally Tewiwi Bakehouse.
- Versi RAW sengaja menyertakan anomali terencana (duplikat, format tanggal campur,
  spasi/kapitalisasi tidak seragam, nilai kosong, dan kuantitas negatif) untuk diproses
  secara terdokumentasi di notebook Data Wrangling & Cleaning (01_data-wrangling-cleaning.ipynb).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

SEED = 2026
RAW_DIR = Path("data") / "raw"


def build_products() -> pd.DataFrame:
    """16 SKU produk asli Tewiwi Bakehouse (4 SKU Best Seller sesuai Pricelist & Tally)."""
    products = [
        ("PRD-001", "Espresso Fudgy Brownies S (10x5)", "Brownies", "pcs", 18000, False, 2, 1.0, 2.8),
        ("PRD-002", "Espresso Fudgy Brownies L (10x20)", "Brownies", "pcs", 62000, True, 2, 1.0, 6.2),
        ("PRD-003", "Blueberry Cheese Crumble", "Soft Sourdough", "pcs", 23000, True, 2, 1.0, 6.8),
        ("PRD-004", "Korean Garlic Creamcheese", "Soft Sourdough", "pcs", 20000, False, 2, 1.0, 3.2),
        ("PRD-005", "Cranberry Walnut Creamcheese", "Soft Sourdough", "pcs", 23000, True, 2, 1.0, 5.8),
        ("PRD-006", "Dusty Choco Hazelnut", "Soft Sourdough", "pcs", 23000, False, 2, 1.0, 3.0),
        ("PRD-007", "Choco Classic (Meses)", "Soft Sourdough", "pcs", 23000, False, 2, 1.0, 2.7),
        ("PRD-008", "Black Matcha", "Soft Sourdough", "pcs", 25000, False, 2, 1.0, 2.5),
        ("PRD-009", "Sosis Abon", "Soft Sourdough", "pcs", 25000, False, 2, 1.0, 2.9),
        ("PRD-010", "Shokupan Loaf (Roti Tawar Susu)", "Loaf", "loaf", 25000, False, 2, 1.0, 2.6),
        ("PRD-011", "Country Bread", "Artisan Sourdough", "loaf", 38000, False, 2, 1.0, 3.3),
        ("PRD-012", "Country Bread Blueberry Cheese", "Artisan Sourdough", "loaf", 55000, False, 2, 1.0, 2.4),
        ("PRD-013", "Paket Alit (11 Roti Kecil + 1 Brownies)", "Paket", "box", 60000, True, 2, 1.0, 5.6),
        ("PRD-014", "Paket Salt Bread (3 pcs)", "Salt Bread", "pack", 36000, False, 2, 1.0, 3.1),
        ("PRD-015", "Japanesse Hotdog Salt Bread", "Salt Bread", "pcs", 32000, False, 2, 1.0, 2.3),
        ("PRD-016", "Sea Salt Thin Cookies (4 pcs)", "Cookies", "pack", 30000, False, 2, 1.0, 2.6),
    ]
    df = pd.DataFrame(
        products,
        columns=[
            "product_id",
            "product_name",
            "category",
            "unit",
            "unit_price",
            "is_best_seller",
            "lead_time_days",
            "capacity_weight",
            "base_demand_weight",
        ],
    )
    df["is_active"] = True
    return df


def build_ingredients() -> pd.DataFrame:
    """14 bahan baku utama bakery (kering, perishable, gurih, kemasan)."""
    ingredients = [
        ("ING-001", "Tepung Protein Tinggi", "Dry", "gram", 25000, 5000, False),
        ("ING-002", "Tepung Whole Wheat", "Dry", "gram", 10000, 2000, False),
        ("ING-003", "Sourdough Starter (Ragi Alami)", "Perishable", "gram", 4000, 1000, True),
        ("ING-004", "Gula Pasir", "Dry", "gram", 12000, 2500, False),
        ("ING-005", "Garam Sea Salt", "Dry", "gram", 3000, 500, False),
        ("ING-006", "Unsalted Butter", "Perishable", "gram", 8000, 2000, True),
        ("ING-007", "Cream Cheese", "Perishable", "gram", 7000, 1500, True),
        ("ING-008", "Selai Blueberry", "Perishable", "gram", 5000, 1200, True),
        ("ING-009", "Dark Chocolate Couverture", "Semi-Perishable", "gram", 8000, 2000, False),
        ("ING-010", "Espresso / Kopi Bubuk", "Dry", "gram", 2500, 500, False),
        ("ING-011", "Bubuk Matcha", "Dry", "gram", 1500, 300, False),
        ("ING-012", "Cranberry & Walnut", "Semi-Perishable", "gram", 4500, 1000, False),
        ("ING-013", "Sosis & Abon Sapi", "Perishable", "gram", 4000, 1000, True),
        ("ING-014", "Box Kemasan & Kartu Ucapan", "Packaging", "pcs", 400, 80, False),
    ]
    return pd.DataFrame(
        ingredients,
        columns=[
            "ingredient_id",
            "ingredient_name",
            "category",
            "unit",
            "initial_stock",
            "min_stock_threshold",
            "is_perishable",
        ],
    )


def build_delivery_schedules(
    start_date: date = date(2026, 4, 1),
    end_date: date = date(2026, 12, 29),
    cutoff_historical: date = date(2026, 12, 8),
) -> pd.DataFrame:
    """Jadwal kirim rutin Selasa (weekday=1) & Jumat (weekday=4) dengan penanda H-2."""
    rows = []
    curr = start_date
    idx = 1
    while curr <= end_date:
        if curr.weekday() in (1, 4):
            is_friday = curr.weekday() == 4
            day_name = "Jumat" if is_friday else "Selasa"
            max_cap = 85 if is_friday else 65
            prep_deadline = curr - timedelta(days=2)
            status = "completed" if curr <= cutoff_historical else "open"
            rows.append(
                {
                    "schedule_id": f"SCH-{idx:03d}",
                    "delivery_date": curr.isoformat(),
                    "day_of_week": day_name,
                    "prep_deadline_date": prep_deadline.isoformat(),
                    "max_capacity_pcs": max_cap,
                    "status": status,
                }
            )
            idx += 1
        curr += timedelta(days=1)
    return pd.DataFrame(rows)


def is_payday_week(d: date) -> int:
    """Tanggal 25 s.d. 5 dianggap minggu gajian."""
    return 1 if (d.day >= 25 or d.day <= 5) else 0


def generate_orders_and_items(
    products_df: pd.DataFrame,
    schedules_df: pd.DataFrame,
    rng: np.random.Generator,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Membangkitkan orders dan order_items dengan pola permintaan & batas kapasitas realistis."""
    channels = ["Tally", "WhatsApp", "Shopee"]
    channel_probs = [0.68, 0.25, 0.07]

    shipping_methods = [
        "Kurir Instant (Dipesan oleh customer)",
        "Sameday Ahsan Express",
        "Self-pickup - Komplek Cipta Graha Bandung",
        "Paxel (Pulau Jawa)",
    ]
    shipping_probs = [0.34, 0.36, 0.20, 0.10]

    prod_ids = products_df["product_id"].tolist()
    prod_prices = dict(zip(products_df["product_id"], products_df["unit_price"]))
    prod_weights = products_df["base_demand_weight"].to_numpy()
    prod_probs = prod_weights / prod_weights.sum()

    order_rows = []
    item_rows = []
    order_seq = 1
    item_seq = 1

    total_hist = (schedules_df["status"] == "completed").sum()
    hist_counter = 0

    for _, sch in schedules_df.iterrows():
        sch_id = sch["schedule_id"]
        deliv_dt = date.fromisoformat(sch["delivery_date"])
        max_cap = int(sch["max_capacity_pcs"])
        sch_status = sch["status"]

        if sch_status == "open":
            if deliv_dt == date(2026, 12, 11):
                target_confirmed_pcs = int(round(max_cap * 0.90))
            elif deliv_dt == date(2026, 12, 15):
                target_confirmed_pcs = int(round(max_cap * 0.55))
            elif deliv_dt == date(2026, 12, 18):
                target_confirmed_pcs = int(round(max_cap * 0.30))
            else:
                target_confirmed_pcs = 0
        else:
            friday_factor = 1.32 if deliv_dt.weekday() == 4 else 1.00
            payday_factor = 1.20 if is_payday_week(deliv_dt) else 1.00
            trend_factor = 1.0 + 0.24 * (hist_counter / max(total_hist - 1, 1))
            base_qty = 32.0 * friday_factor * payday_factor * trend_factor
            noise = rng.normal(0, 2.5)
            target_confirmed_pcs = int(np.clip(round(base_qty + noise), 18, max_cap))
            hist_counter += 1

        if target_confirmed_pcs == 0:
            continue

        expected_per_prod = target_confirmed_pcs * prod_probs
        prod_qtys = np.maximum(
            0, np.round(expected_per_prod + rng.normal(0, 0.55, size=len(prod_ids)))
        ).astype(int)

        diff = target_confirmed_pcs - int(prod_qtys.sum())
        while diff != 0:
            if diff > 0:
                pick = int(rng.choice(len(prod_ids), p=prod_probs))
                prod_qtys[pick] += 1
                diff -= 1
            else:
                nonzero = np.where(prod_qtys > 0)[0]
                pick = int(rng.choice(nonzero))
                prod_qtys[pick] -= 1
                diff += 1

        remaining_map = {pid: int(q) for pid, q in zip(prod_ids, prod_qtys) if q > 0}
        has_bulk_today = (sch_status == "completed") and (rng.random() < 0.20)
        bulk_created = False

        while remaining_map:
            avail_pids = list(remaining_map.keys())
            total_rem = sum(remaining_map.values())

            is_bulk = False
            if has_bulk_today and not bulk_created and total_rem >= 10:
                is_bulk = True
                bulk_created = True
                order_target = min(total_rem, int(rng.integers(10, 17)))
                n_items = min(len(avail_pids), int(rng.integers(2, 5)))
            else:
                order_target = min(total_rem, int(rng.integers(1, 6)))
                n_items = min(len(avail_pids), int(rng.choice([1, 2, 3], p=[0.48, 0.37, 0.15])))

            chosen_pids = list(rng.choice(avail_pids, size=n_items, replace=False))
            picked: dict[str, int] = {}
            picked_sum = 0

            for pid in chosen_pids:
                take = min(1, remaining_map[pid])
                picked[pid] = take
                remaining_map[pid] -= take
                picked_sum += take

            while picked_sum < order_target:
                candidates = [p for p in chosen_pids if remaining_map[p] > 0]
                if not candidates:
                    break
                p = str(rng.choice(candidates))
                picked[p] += 1
                remaining_map[p] -= 1
                picked_sum += 1

            for pid in list(remaining_map.keys()):
                if remaining_map[pid] <= 0:
                    del remaining_map[pid]

            order_id = f"ORD-{order_seq:05d}"
            order_seq += 1
            days_before = int(rng.integers(2, 7))
            order_dt = deliv_dt - timedelta(days=days_before)
            cust_code = f"CUST-{int(rng.integers(1, 220)):04d}"
            channel = str(rng.choice(channels, p=channel_probs))
            ship = (
                "Paxel (Pulau Jawa)"
                if channel == "Shopee"
                else str(rng.choice(shipping_methods, p=shipping_probs))
            )
            has_card = bool(rng.random() < (0.35 if is_bulk else 0.14))

            order_value = 0
            order_total_qty = sum(picked.values())
            for pid, q in picked.items():
                price = int(prod_prices[pid])
                sub = int(price * q)
                order_value += sub
                item_rows.append(
                    {
                        "order_item_id": f"ITM-{item_seq:05d}",
                        "order_id": order_id,
                        "product_id": pid,
                        "quantity": int(q),
                        "unit_price_at_order": price,
                        "subtotal": sub,
                    }
                )
                item_seq += 1

            order_rows.append(
                {
                    "order_id": order_id,
                    "order_date": order_dt.isoformat(),
                    "schedule_id": sch_id,
                    "delivery_date": deliv_dt.isoformat(),
                    "customer_code": cust_code,
                    "source_channel": channel,
                    "shipping_method": ship,
                    "has_greeting_card": has_card,
                    "is_bulk_order": bool(is_bulk or order_total_qty >= 10),
                    "status": "confirmed",
                    "total_qty": int(order_total_qty),
                    "total_order_value": int(order_value),
                }
            )

        n_non_confirmed = (
            int(rng.choice([0, 1, 2], p=[0.35, 0.45, 0.20])) if sch_status == "completed" else 1
        )
        for _ in range(n_non_confirmed):
            status = (
                "cancelled" if (sch_status == "completed" and rng.random() < 0.78) else "pending"
            )
            is_bulk_cancel = (status == "cancelled") and (rng.random() < 0.25)
            n_items = int(rng.integers(1, 3))
            chosen_prods = rng.choice(prod_ids, size=n_items, replace=False, p=prod_probs)
            qtys = (
                rng.integers(5, 11, size=n_items)
                if is_bulk_cancel
                else rng.integers(1, 4, size=n_items)
            )

            order_id = f"ORD-{order_seq:05d}"
            order_seq += 1
            days_before = int(rng.integers(1, 6))
            order_dt = deliv_dt - timedelta(days=days_before)
            cust_code = f"CUST-{int(rng.integers(1, 220)):04d}"
            channel = str(rng.choice(channels, p=channel_probs))
            ship = (
                "Paxel (Pulau Jawa)"
                if channel == "Shopee"
                else str(rng.choice(shipping_methods, p=shipping_probs))
            )

            order_value = 0
            order_total_qty = int(qtys.sum())
            for pid, q in zip(chosen_prods, qtys):
                price = int(prod_prices[str(pid)])
                sub = int(price * int(q))
                order_value += sub
                item_rows.append(
                    {
                        "order_item_id": f"ITM-{item_seq:05d}",
                        "order_id": order_id,
                        "product_id": str(pid),
                        "quantity": int(q),
                        "unit_price_at_order": price,
                        "subtotal": sub,
                    }
                )
                item_seq += 1

            order_rows.append(
                {
                    "order_id": order_id,
                    "order_date": order_dt.isoformat(),
                    "schedule_id": sch_id,
                    "delivery_date": deliv_dt.isoformat(),
                    "customer_code": cust_code,
                    "source_channel": channel,
                    "shipping_method": ship,
                    "has_greeting_card": False,
                    "is_bulk_order": bool(order_total_qty >= 10),
                    "status": status,
                    "total_qty": order_total_qty,
                    "total_order_value": order_value,
                }
            )

    return pd.DataFrame(order_rows), pd.DataFrame(item_rows)


def generate_stock_movements(
    ingredients_df: pd.DataFrame,
    schedules_df: pd.DataFrame,
    orders_df: pd.DataFrame,
    rng: np.random.Generator,
) -> pd.DataFrame:
    """Membangkitkan riwayat mutasi stok (in, out, used, waste) tanpa saldo negatif."""
    stock_bal = dict(
        zip(ingredients_df["ingredient_id"], ingredients_df["initial_stock"].astype(float))
    )
    min_thresh = dict(
        zip(ingredients_df["ingredient_id"], ingredients_df["min_stock_threshold"].astype(float))
    )
    perishable = dict(
        zip(ingredients_df["ingredient_id"], ingredients_df["is_perishable"].astype(bool))
    )

    conf_qty = (
        orders_df[orders_df["status"] == "confirmed"]
        .groupby("schedule_id")["total_qty"]
        .sum()
        .to_dict()
    )
    cancel_bulk = (
        orders_df[(orders_df["status"] == "cancelled") & (orders_df["is_bulk_order"])]
        .groupby("schedule_id")["total_qty"]
        .sum()
        .to_dict()
    )

    usage_rate = {
        "ING-001": 85.0,
        "ING-002": 22.0,
        "ING-003": 18.0,
        "ING-004": 25.0,
        "ING-005": 4.0,
        "ING-006": 24.0,
        "ING-007": 20.0,
        "ING-008": 12.0,
        "ING-009": 18.0,
        "ING-010": 5.0,
        "ING-011": 3.0,
        "ING-012": 10.0,
        "ING-013": 9.0,
        "ING-014": 1.0,
    }

    rows = []
    mov_seq = 1
    hist_schedules = schedules_df[schedules_df["status"] == "completed"]

    for _, sch in hist_schedules.iterrows():
        sch_id = sch["schedule_id"]
        prep_dt = date.fromisoformat(sch["prep_deadline_date"])
        deliv_dt = date.fromisoformat(sch["delivery_date"])
        total_pcs = int(conf_qty.get(sch_id, 0))
        cancelled_bulk_pcs = int(cancel_bulk.get(sch_id, 0))

        if total_pcs == 0:
            continue

        for ing_id in ingredients_df["ingredient_id"]:
            if stock_bal[ing_id] < min_thresh[ing_id] * 1.8:
                restock_qty = int(round(min_thresh[ing_id] * float(rng.uniform(2.5, 4.0))))
                stock_bal[ing_id] += restock_qty
                rows.append(
                    {
                        "movement_id": f"MOV-{mov_seq:05d}",
                        "ingredient_id": ing_id,
                        "movement_date": (prep_dt - timedelta(days=1)).isoformat(),
                        "schedule_id": sch_id,
                        "movement_type": "in",
                        "quantity": restock_qty,
                        "stock_after": int(round(stock_bal[ing_id])),
                        "notes": "Pembelian rutin supplier bahan baku",
                    }
                )
                mov_seq += 1

            used_qty = int(round(total_pcs * usage_rate[ing_id] * float(rng.uniform(0.90, 1.12))))
            used_qty = max(1, min(used_qty, int(stock_bal[ing_id] * 0.85)))
            stock_bal[ing_id] -= used_qty
            rows.append(
                {
                    "movement_id": f"MOV-{mov_seq:05d}",
                    "ingredient_id": ing_id,
                    "movement_date": prep_dt.isoformat(),
                    "schedule_id": sch_id,
                    "movement_type": "used",
                    "quantity": used_qty,
                    "stock_after": int(round(stock_bal[ing_id])),
                    "notes": f"Produksi batch kirim {sch['delivery_date']}",
                }
            )
            mov_seq += 1

            if rng.random() < 0.04 and stock_bal[ing_id] > min_thresh[ing_id]:
                out_qty = int(max(1, round(used_qty * 0.08)))
                out_qty = min(out_qty, int(stock_bal[ing_id] * 0.2))
                if out_qty > 0:
                    stock_bal[ing_id] -= out_qty
                    rows.append(
                        {
                            "movement_id": f"MOV-{mov_seq:05d}",
                            "ingredient_id": ing_id,
                            "movement_date": deliv_dt.isoformat(),
                            "schedule_id": sch_id,
                            "movement_type": "out",
                            "quantity": out_qty,
                            "stock_after": int(round(stock_bal[ing_id])),
                            "notes": "Pemakaian sampel konten / uji resep internal",
                        }
                    )
                    mov_seq += 1

            waste_prob = 0.22 if perishable[ing_id] else 0.03
            if cancelled_bulk_pcs > 0 and perishable[ing_id]:
                waste_prob = 0.65

            if rng.random() < waste_prob and stock_bal[ing_id] > 20:
                base_waste_pct = (
                    rng.uniform(0.06, 0.16) if perishable[ing_id] else rng.uniform(0.02, 0.05)
                )
                if cancelled_bulk_pcs > 0 and perishable[ing_id]:
                    base_waste_pct += rng.uniform(0.08, 0.18)
                    reason = "Sisa bahan terbuang akibat pembatalan pesanan besar (H-2)"
                else:
                    reason = (
                        "Bahan perishable melewati batas kesegaran / over-prep"
                        if perishable[ing_id]
                        else "Kerusakan kemasan / tumpah saat persiapan"
                    )
                waste_qty = int(max(1, round(used_qty * base_waste_pct)))
                waste_qty = min(waste_qty, int(stock_bal[ing_id] * 0.25))
                if waste_qty > 0:
                    stock_bal[ing_id] -= waste_qty
                    rows.append(
                        {
                            "movement_id": f"MOV-{mov_seq:05d}",
                            "ingredient_id": ing_id,
                            "movement_date": deliv_dt.isoformat(),
                            "schedule_id": sch_id,
                            "movement_type": "waste",
                            "quantity": waste_qty,
                            "stock_after": int(round(stock_bal[ing_id])),
                            "notes": reason,
                        }
                    )
                    mov_seq += 1

    return pd.DataFrame(rows)


def inject_raw_imperfections(
    products_df: pd.DataFrame,
    schedules_df: pd.DataFrame,
    orders_df: pd.DataFrame,
    items_df: pd.DataFrame,
    ingredients_df: pd.DataFrame,
    movements_df: pd.DataFrame,
    rng: np.random.Generator,
) -> dict[str, pd.DataFrame]:
    """Menyuntikkan anomali realistis pada dataset RAW untuk tahap Data Wrangling."""
    raw_products = products_df.drop(columns=["base_demand_weight"]).copy()
    raw_products.loc[raw_products["product_id"] == "PRD-009", "product_name"] = "  Abon Sosis  "

    raw_schedules = schedules_df.copy()

    raw_orders = orders_df.copy()
    date_idx = rng.choice(
        raw_orders.index, size=max(1, int(len(raw_orders) * 0.05)), replace=False
    )
    raw_orders.loc[date_idx, "order_date"] = raw_orders.loc[date_idx, "order_date"].apply(
        lambda s: datetime.strptime(s, "%Y-%m-%d").strftime("%d/%m/%Y")
    )
    chan_idx = rng.choice(
        raw_orders.index, size=max(1, int(len(raw_orders) * 0.04)), replace=False
    )
    raw_orders.loc[chan_idx, "source_channel"] = (
        raw_orders.loc[chan_idx, "source_channel"].str.lower() + " "
    )
    miss_idx = rng.choice(
        raw_orders.index, size=max(1, int(len(raw_orders) * 0.02)), replace=False
    )
    raw_orders.loc[miss_idx, "shipping_method"] = np.nan
    raw_orders = pd.concat(
        [raw_orders, raw_orders.sample(frac=0.02, random_state=SEED)], ignore_index=True
    )

    raw_items = items_df.copy()
    bad_idx = rng.choice(raw_items.index, size=5, replace=False)
    raw_items.loc[bad_idx[:3], "quantity"] = -raw_items.loc[bad_idx[:3], "quantity"]
    raw_items.loc[bad_idx[3:], "subtotal"] = np.nan
    raw_items = pd.concat(
        [raw_items, raw_items.sample(frac=0.015, random_state=SEED)], ignore_index=True
    )

    raw_ingredients = ingredients_df.copy()

    raw_movements = movements_df.copy()
    mv_idx = rng.choice(
        raw_movements.index, size=max(1, int(len(raw_movements) * 0.03)), replace=False
    )
    raw_movements.loc[mv_idx, "movement_type"] = raw_movements.loc[
        mv_idx, "movement_type"
    ].str.upper()
    raw_movements = pd.concat(
        [raw_movements, raw_movements.sample(frac=0.01, random_state=SEED)], ignore_index=True
    )

    return {
        "products_raw.csv": raw_products,
        "delivery_schedules_raw.csv": raw_schedules,
        "orders_raw.csv": raw_orders,
        "order_items_raw.csv": raw_items,
        "ingredients_raw.csv": raw_ingredients,
        "stock_movements_raw.csv": raw_movements,
    }


def main() -> None:
    rng = np.random.default_rng(SEED)
    RAW_DIR.mkdir(parents=True, exist_ok=True)

    products_full = build_products()
    ingredients_df = build_ingredients()
    schedules_df = build_delivery_schedules()
    orders_df, items_df = generate_orders_and_items(products_full, schedules_df, rng)
    movements_df = generate_stock_movements(ingredients_df, schedules_df, orders_df, rng)

    raw_files = inject_raw_imperfections(
        products_full, schedules_df, orders_df, items_df, ingredients_df, movements_df, rng
    )

    print("=== GENERASI RAW DATASET TEWIWI BAKEHOUSE SELESAI ===")
    print(f"Folder output: {RAW_DIR.resolve()}\n")
    for fname, df in raw_files.items():
        out_path = RAW_DIR / fname
        df.to_csv(out_path, index=False)
        print(f"- {fname:<28} : {len(df):,} baris | {df.shape[1]} kolom")


if __name__ == "__main__":
    main()
