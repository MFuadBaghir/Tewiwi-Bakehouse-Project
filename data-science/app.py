import json
from datetime import date
from pathlib import Path

import joblib
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import streamlit as st
from sklearn.compose import ColumnTransformer
from sklearn.linear_model import Ridge
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

# ==============================================================================
# KONFIGURASI HALAMAN & PALET WARNA TEWIWI BAKEHOUSE
# ==============================================================================
st.set_page_config(
    page_title="Tewiwi Bakehouse — Dasbor Pemantauan & Perkiraan Permintaan",
    page_icon="🍞",
    layout="wide",
    initial_sidebar_state="expanded",
)

PALETTE = {
    "royal": "#2f3bae",
    "royal_dark": "#232c85",
    "cobalt": "#4f6fd0",
    "sky": "#bfd3f0",
    "mist": "#eaf0fb",
    "cream": "#f6f0e6",
    "paper": "#fffdf8",
    "crust": "#8b5e3c",
    "toast": "#d79a55",
    "ink": "#1b2257",
    "muted": "#565d8a",
    "line": "#d9dff0",
    "danger": "#b3261e",
    "danger_bg": "#fbe3e0",
    "ok": "#1a5a2e",
    "ok_bg": "#d8f0de",
    "warn": "#7a4a00",
    "warn_bg": "#fdebc8",
}

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data" / "cleaned"
MODEL_DIR = BASE_DIR / "models"


def inject_tewiwi_theme() -> None:
    """Menerapkan gaya visual dan palet warna khas Tewiwi Bakehouse."""
    st.markdown(
        f"""
        <style>
        @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Fredoka:wght@500;600&display=swap');

        html, body, [class*="css"] {{
            font-family: 'DM Sans', system-ui, -apple-system, 'Segoe UI', sans-serif;
            color: {PALETTE["ink"]};
        }}

        /* Latar utama bernuansa krem dengan pola titik halus */
        .stApp {{
            background-color: {PALETTE["cream"]};
            background-image: radial-gradient(rgba(47, 59, 174, 0.08) 1.2px, transparent 1.4px);
            background-size: 22px 22px;
        }}

        /* Tipografi judul bergaya Fredoka */
        h1, h2, h3, h4 {{
            font-family: 'Fredoka', 'DM Sans', system-ui, sans-serif !important;
            color: {PALETTE["royal"]} !important;
            letter-spacing: 0.1px;
        }}

        /* Sidebar terang bernuansa kertas hangat agar seluruh kontrol mudah dibaca */
        [data-testid="stSidebar"] {{
            background-color: {PALETTE["paper"]};
            border-right: 2px solid {PALETTE["line"]};
        }}
        [data-testid="stSidebar"] h2,
        [data-testid="stSidebar"] h3 {{
            color: {PALETTE["royal"]} !important;
        }}

        /* Kartu merek Tewiwi di bagian atas sidebar */
        .tewiwi-brand-card {{
            background: {PALETTE["royal"]};
            color: {PALETTE["cream"]};
            border-radius: 18px;
            padding: 18px 16px 16px 16px;
            margin-bottom: 14px;
            box-shadow: 0 8px 20px -12px rgba(27, 34, 87, 0.55);
        }}
        .tewiwi-brand-word {{
            font-family: 'Fredoka', sans-serif;
            font-size: 32px;
            font-weight: 600;
            line-height: 1;
            color: {PALETTE["cream"]};
            display: block;
        }}
        .tewiwi-brand-pill {{
            display: inline-block;
            margin-top: 6px;
            margin-left: 14px;
            padding: 2px 12px;
            border-radius: 999px;
            background: {PALETTE["cream"]};
            color: {PALETTE["royal"]};
            font-family: 'Fredoka', sans-serif;
            font-size: 12px;
            font-weight: 600;
            transform: rotate(-3deg);
        }}
        .tewiwi-brand-sub {{
            display: block;
            margin-top: 10px;
            font-size: 12px;
            color: {PALETTE["sky"]};
            line-height: 1.35;
        }}

        /* Banner header utama */
        .tewiwi-hero {{
            background: {PALETTE["paper"]};
            border: 1.5px solid {PALETTE["line"]};
            border-left: 6px solid {PALETTE["royal"]};
            border-radius: 18px;
            padding: 18px 22px;
            margin-bottom: 14px;
            box-shadow: 0 2px 0 rgba(27, 34, 87, 0.06), 0 10px 24px -18px rgba(27, 34, 87, 0.28);
        }}
        .tewiwi-hero h1 {{
            margin: 0 0 6px 0 !important;
            font-size: 28px !important;
            color: {PALETTE["royal"]} !important;
        }}
        .tewiwi-hero p {{
            margin: 0;
            font-size: 14px;
            color: {PALETTE["muted"]};
            line-height: 1.5;
        }}

        /* Kartu KPI (st.metric) */
        [data-testid="stMetric"] {{
            background-color: {PALETTE["paper"]};
            border: 1.5px solid {PALETTE["line"]};
            border-radius: 16px;
            padding: 14px 16px;
            box-shadow: 0 2px 0 rgba(27, 34, 87, 0.05), 0 10px 22px -18px rgba(27, 34, 87, 0.25);
        }}
        [data-testid="stMetricLabel"] {{
            color: {PALETTE["muted"]} !important;
            font-weight: 500;
        }}
        [data-testid="stMetricValue"] {{
            color: {PALETTE["ink"]} !important;
            font-family: 'Fredoka', 'DM Sans', sans-serif !important;
            font-weight: 600;
        }}

        /* Tab navigasi bergaya pil */
        .stTabs [data-baseweb="tab-list"] {{
            gap: 8px;
            background: {PALETTE["paper"]};
            padding: 6px;
            border-radius: 16px;
            border: 1.5px solid {PALETTE["line"]};
        }}
        .stTabs [data-baseweb="tab"] {{
            border-radius: 12px;
            padding: 8px 16px;
            color: {PALETTE["muted"]};
            font-weight: 600;
            background-color: transparent;
        }}
        .stTabs [aria-selected="true"] {{
            background-color: {PALETTE["royal"]} !important;
            color: {PALETTE["paper"]} !important;
        }}
        .stTabs [data-baseweb="tab-highlight"] {{
            display: none;
        }}

        /* Expander & tabel */
        [data-testid="stExpander"] {{
            background-color: {PALETTE["paper"]};
            border: 1.5px solid {PALETTE["line"]};
            border-radius: 14px;
        }}
        [data-testid="stDataFrame"] {{
            background-color: {PALETTE["paper"]};
            border-radius: 12px;
            overflow: hidden;
        }}

        /* Kartu konteks prediksi */
        .tewiwi-context-box {{
            background: {PALETTE["mist"]};
            border: 1.5px solid {PALETTE["sky"]};
            border-radius: 14px;
            padding: 12px 14px;
            font-size: 13.5px;
            color: {PALETTE["ink"]};
            line-height: 1.6;
        }}
        </style>
        """,
        unsafe_allow_html=True,
    )


def style_axes(ax, grid_axis: str = "y") -> None:
    """Merapikan tampilan grafik Matplotlib agar selaras dengan tema Tewiwi Bakehouse."""
    ax.set_facecolor(PALETTE["paper"])
    ax.figure.patch.set_facecolor(PALETTE["paper"])
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color(PALETTE["line"])
    ax.spines["bottom"].set_color(PALETTE["line"])
    ax.tick_params(colors=PALETTE["ink"], labelsize=9)
    ax.xaxis.label.set_color(PALETTE["muted"])
    ax.yaxis.label.set_color(PALETTE["muted"])
    ax.grid(axis=grid_axis, linestyle="--", alpha=0.55, color=PALETTE["line"])
    ax.set_axisbelow(True)


# ==============================================================================
# FUNGSI HELPER & PEMUATAN DATA
# ==============================================================================
def format_rp(val: float | int) -> str:
    return f"Rp{int(round(val)):,}".replace(",", ".")


def format_int(val: float | int) -> str:
    return f"{int(round(val)):,}".replace(",", ".")


def is_payday_week(d: date) -> int:
    return 1 if (d.day >= 25 or d.day <= 5) else 0


@st.cache_data
def load_default_data() -> dict[str, pd.DataFrame]:
    return {
        "products": pd.read_csv(DATA_DIR / "products.csv"),
        "schedules": pd.read_csv(DATA_DIR / "delivery_schedules.csv"),
        "orders": pd.read_csv(DATA_DIR / "orders.csv"),
        "order_items": pd.read_csv(DATA_DIR / "order_items.csv"),
        "ingredients": pd.read_csv(DATA_DIR / "ingredients.csv"),
        "movements": pd.read_csv(DATA_DIR / "stock_movements.csv"),
        "demand_features": pd.read_csv(DATA_DIR / "demand_features.csv"),
        "history_snapshot": pd.read_csv(MODEL_DIR / "latest_history_snapshot.csv"),
    }


@st.cache_data
def load_metadata() -> dict:
    with open(MODEL_DIR / "model_metadata.json", "r", encoding="utf-8") as f:
        return json.load(f)


@st.cache_resource
def load_demand_model():
    """Memuat model tersimpan; melatih ulang otomatis jika versi scikit-learn server berbeda."""
    model_path = MODEL_DIR / "demand_model.joblib"
    metadata = load_metadata()
    try:
        return joblib.load(model_path)
    except Exception:
        df_feat = pd.read_csv(DATA_DIR / "demand_features.csv")
        cat_cols = metadata["features_categorical"]
        num_cols = metadata["features_numerical"]
        alpha = float(metadata.get("best_params", {}).get("alpha", 5.0))
        preprocessor = ColumnTransformer(
            transformers=[
                ("cat", OneHotEncoder(handle_unknown="ignore"), cat_cols),
                ("num", StandardScaler(), num_cols),
            ]
        )
        pipeline = Pipeline(
            steps=[
                ("preprocessor", preprocessor),
                ("regressor", Ridge(alpha=alpha)),
            ]
        )
        pipeline.fit(df_feat[cat_cols + num_cols], df_feat["target_qty"])
        return pipeline


def validate_uploaded_csv(
    uploaded_file,
    required_cols: list[str],
    label: str,
    date_col: str | None = None,
) -> pd.DataFrame | None:
    if uploaded_file is None:
        return None
    try:
        df = pd.read_csv(uploaded_file)
        if df.empty:
            st.sidebar.error(f"File {label} kosong.")
            return None
        missing = [c for c in required_cols if c not in df.columns]
        if missing:
            st.sidebar.error(f"File {label} belum lengkap. Kolom yang dibutuhkan: {', '.join(missing)}")
            return None
        if date_col and pd.to_datetime(df[date_col], errors="coerce").isna().all():
            st.sidebar.error(f"Format kolom tanggal '{date_col}' pada {label} tidak valid (gunakan YYYY-MM-DD).")
            return None
        st.sidebar.success(f"Data {label} diperbarui ({len(df):,} baris).")
        return df
    except Exception as exc:
        st.sidebar.error(f"Gagal membaca file {label}: {exc}")
        return None


def predict_demand(
    model,
    metadata: dict,
    products: pd.DataFrame,
    hist: pd.DataFrame,
    target_dt: date,
    max_capacity_pcs: int,
) -> pd.DataFrame:
    is_fri = 1 if target_dt.weekday() == 4 else 0
    rows = []
    for _, prow in products.iterrows():
        pid = prow["product_id"]
        phist = hist[hist["product_id"] == pid].sort_values("delivery_date")
        last_vals = phist["target_qty"].to_numpy()
        same_day_vals = phist[phist["is_friday"] == is_fri]["target_qty"].to_numpy()

        lag_1 = int(last_vals[-1]) if len(last_vals) >= 1 else 0
        lag_2 = int(last_vals[-2]) if len(last_vals) >= 2 else lag_1
        lag_4 = (
            float(last_vals[-4])
            if len(last_vals) >= 4
            else (float(np.mean(last_vals)) if len(last_vals) else 0.0)
        )
        roll_4 = float(np.mean(last_vals[-4:])) if len(last_vals) >= 1 else 0.0
        roll_std = float(np.std(last_vals[-4:], ddof=1)) if len(last_vals) >= 2 else 0.0
        same_day_m2 = float(np.mean(same_day_vals[-2:])) if len(same_day_vals) >= 1 else roll_4
        next_idx = int(phist["schedule_index"].max()) + 1 if len(phist) >= 1 else 1

        rows.append(
            {
                "product_id": pid,
                "product_name": prow["product_name"],
                "category": prow["category"],
                "unit_price": int(prow["unit_price"]),
                "is_best_seller": int(prow["is_best_seller"]),
                "is_friday": is_fri,
                "month": int(target_dt.month),
                "is_payday_week": is_payday_week(target_dt),
                "schedule_index": next_idx,
                "max_capacity_pcs": int(max_capacity_pcs),
                "lag_1_qty": lag_1,
                "lag_2_qty": lag_2,
                "lag_4_qty": round(lag_4, 2),
                "rolling_mean_4": round(roll_4, 2),
                "rolling_std_4": round(roll_std, 2),
                "same_day_lag_mean_2": round(same_day_m2, 2),
            }
        )

    inf_df = pd.DataFrame(rows)
    feature_cols = metadata["features_categorical"] + metadata["features_numerical"]
    raw_preds = np.clip(model.predict(inf_df[feature_cols]), 0, None)
    inf_df["predicted_qty_raw"] = np.round(raw_preds, 2)
    inf_df["predicted_qty"] = np.rint(raw_preds).astype(int)
    inf_df["est_value_rp"] = inf_df["predicted_qty"] * inf_df["unit_price"]
    return inf_df.sort_values("predicted_qty_raw", ascending=False).reset_index(drop=True)


# ==============================================================================
# TERAPKAN TEMA & MUAT DATA
# ==============================================================================
inject_tewiwi_theme()

data = load_default_data()
metadata = load_metadata()

products = data["products"].copy()
schedules = data["schedules"].copy()
orders = data["orders"].copy()
order_items = data["order_items"].copy()
ingredients = data["ingredients"].copy()
movements = data["movements"].copy()
history_snapshot = data["history_snapshot"].copy()

# Angka referensi awal (dihitung dinamis dari data bawaan untuk perbandingan jika ada unggahan CSV baru)
ref_conf = data["orders"][data["orders"]["status"] == "confirmed"]
REF_STATS = {
    "confirmed": len(ref_conf),
    "cancelled": int((data["orders"]["status"] == "cancelled").sum()),
    "pending": int((data["orders"]["status"] == "pending").sum()),
    "units": int(ref_conf["total_qty"].sum()),
    "revenue": int(ref_conf["total_order_value"].sum()),
}

# ==============================================================================
# SIDEBAR: IDENTITAS, UNGGAH DATA & FILTER
# ==============================================================================
st.sidebar.markdown(
    """
    <div class="tewiwi-brand-card">
        <span class="tewiwi-brand-word">tewiwi</span>
        <span class="tewiwi-brand-pill">bakehouse</span>
        <span class="tewiwi-brand-sub">Pemantauan Pesanan, Stok &amp; Perkiraan Permintaan</span>
    </div>
    """,
    unsafe_allow_html=True,
)

st.sidebar.subheader("1. Pembaruan Data (Opsional)")
st.sidebar.caption("Unggah file CSV terbaru untuk memperbarui seluruh grafik dan ringkasan.")

with st.sidebar.expander("📥 Unduh contoh format CSV"):
    st.download_button(
        "Contoh orders.csv",
        data=data["orders"].head(5).to_csv(index=False).encode("utf-8"),
        file_name="contoh_orders.csv",
        mime="text/csv",
        use_container_width=True,
    )
    st.download_button(
        "Contoh order_items.csv",
        data=data["order_items"].head(5).to_csv(index=False).encode("utf-8"),
        file_name="contoh_order_items.csv",
        mime="text/csv",
        use_container_width=True,
    )
    st.download_button(
        "Contoh stock_movements.csv",
        data=data["movements"].head(5).to_csv(index=False).encode("utf-8"),
        file_name="contoh_stock_movements.csv",
        mime="text/csv",
        use_container_width=True,
    )

up_orders = st.sidebar.file_uploader("Upload data pesanan (orders.csv)", type=["csv"], key="up_orders")
up_items = st.sidebar.file_uploader("Upload detail item (order_items.csv)", type=["csv"], key="up_items")
up_mov = st.sidebar.file_uploader("Upload mutasi stok (stock_movements.csv)", type=["csv"], key="up_mov")

df_up_orders = validate_uploaded_csv(
    up_orders,
    ["order_id", "schedule_id", "delivery_date", "source_channel", "status", "total_qty", "total_order_value"],
    "orders.csv",
    date_col="delivery_date",
)
if df_up_orders is not None:
    orders = df_up_orders.copy()
    orders["status"] = orders["status"].astype(str).str.strip().str.lower()

df_up_items = validate_uploaded_csv(
    up_items,
    ["order_item_id", "order_id", "product_id", "quantity", "unit_price_at_order", "subtotal"],
    "order_items.csv",
)
if df_up_items is not None:
    order_items = df_up_items.copy()

df_up_mov = validate_uploaded_csv(
    up_mov,
    ["movement_id", "ingredient_id", "movement_date", "schedule_id", "movement_type", "quantity", "stock_after"],
    "stock_movements.csv",
    date_col="movement_date",
)
if df_up_mov is not None:
    movements = df_up_mov.copy()
    movements["movement_type"] = movements["movement_type"].astype(str).str.strip().str.lower()

# Konversi tanggal aman
schedules["delivery_date_dt"] = pd.to_datetime(schedules["delivery_date"], errors="coerce")
orders["delivery_date_dt"] = pd.to_datetime(orders["delivery_date"], errors="coerce")
orders = orders.dropna(subset=["delivery_date_dt"]).copy()

# Gabungkan metadata jadwal ke orders
orders_enriched = orders.merge(
    schedules[["schedule_id", "day_of_week", "max_capacity_pcs", "status"]].rename(
        columns={"status": "schedule_status"}
    ),
    on="schedule_id",
    how="left",
)
orders_enriched["day_of_week"] = orders_enriched["day_of_week"].fillna(
    orders_enriched["delivery_date_dt"].dt.weekday.map({1: "Selasa", 4: "Jumat"}).fillna("Lainnya")
)
orders_enriched["schedule_status"] = orders_enriched["schedule_status"].fillna("completed")

st.sidebar.divider()
st.sidebar.subheader("2. Filter Analisis")

min_dt = orders_enriched["delivery_date_dt"].min().date()
max_dt = orders_enriched["delivery_date_dt"].max().date()
date_range = st.sidebar.date_input(
    "Rentang Tanggal Kirim",
    value=(min_dt, max_dt),
    min_value=min_dt,
    max_value=max_dt,
)

if isinstance(date_range, tuple) and len(date_range) == 2:
    start_dt, end_dt = date_range
elif isinstance(date_range, tuple) and len(date_range) == 1:
    start_dt = end_dt = date_range[0]
else:
    start_dt = end_dt = date_range

STATUS_LABELS = {
    "completed": "Jadwal Selesai",
    "open": "Jadwal Mendatang",
}
schedule_scope = st.sidebar.multiselect(
    "Status Jadwal",
    options=["completed", "open"],
    default=["completed", "open"],
    format_func=lambda s: STATUS_LABELS.get(s, s),
    help="Jadwal Selesai = pengiriman historis; Jadwal Mendatang = slot pengiriman yang sedang dibuka.",
)

days_selected = st.sidebar.multiselect(
    "Hari Pengiriman",
    options=["Selasa", "Jumat"],
    default=["Selasa", "Jumat"],
)

channels_all = sorted(orders_enriched["source_channel"].dropna().unique().tolist())
channels_selected = st.sidebar.multiselect(
    "Kanal Pemesanan",
    options=channels_all,
    default=channels_all,
)

categories_all = sorted(products["category"].dropna().unique().tolist())
categories_selected = st.sidebar.multiselect(
    "Kategori Produk (Analisis SKU)",
    options=categories_all,
    default=categories_all,
)

# Terapkan filter pada orders
mask_orders = (
    (orders_enriched["delivery_date_dt"].dt.date >= start_dt)
    & (orders_enriched["delivery_date_dt"].dt.date <= end_dt)
    & (orders_enriched["schedule_status"].isin(schedule_scope))
    & (orders_enriched["day_of_week"].isin(days_selected))
    & (orders_enriched["source_channel"].isin(channels_selected))
)
filtered_orders = orders_enriched[mask_orders].copy()
filtered_conf = filtered_orders[filtered_orders["status"] == "confirmed"].copy()

# ==============================================================================
# HEADER UTAMA
# ==============================================================================
st.markdown(
    """
    <div class="tewiwi-hero">
        <h1>🍞 Tewiwi Bakehouse — Dasbor Pemantauan &amp; Perkiraan Permintaan</h1>
        <p>
            <strong>Catatan Data:</strong> Data transaksi dan stok pada dasbor ini merupakan <strong>data simulasi</strong>
            berbasis katalog menu serta jadwal kirim Selasa &amp; Jumat Tewiwi Bakehouse, tanpa memuat data pribadi pelanggan.
            Estimasi omzet menunjukkan <strong>total nilai pesanan terkonfirmasi</strong>, bukan uang diterima atau laba usaha.
        </p>
    </div>
    """,
    unsafe_allow_html=True,
)

tab1, tab2, tab3, tab4 = st.tabs(
    [
        "📊 Ringkasan & Tren",
        "🥐 Performa Produk & Kanal",
        "🧈 Stok Bahan & Waste",
        "🔮 Perkiraan Permintaan",
    ]
)

# ==============================================================================
# TAB 1: RINGKASAN & TREN PERMINTAAN
# ==============================================================================
with tab1:
    st.subheader("Indikator Utama Bisnis (Sesuai Filter)")

    total_conf_orders = len(filtered_conf)
    total_conf_units = int(filtered_conf["total_qty"].sum())
    total_conf_rev = int(filtered_conf["total_order_value"].sum())
    total_cancelled = int((filtered_orders["status"] == "cancelled").sum())
    total_pending = int((filtered_orders["status"] == "pending").sum())
    aov = total_conf_rev / total_conf_orders if total_conf_orders > 0 else 0

    c1, c2, c3, c4 = st.columns(4)
    c1.metric("Pesanan Terkonfirmasi", format_int(total_conf_orders))
    c2.metric("Total Unit Terkonfirmasi", f"{format_int(total_conf_units)} pcs")
    c3.metric("Estimasi Omzet (Nilai Pesanan)", format_rp(total_conf_rev))
    c4.metric("Rata-rata Nilai Pesanan", format_rp(aov))

    st.caption(
        f"Pesanan yang tidak dihitung dalam estimasi omzet pada filter aktif — "
        f"**Menunggu (Pending):** {format_int(total_pending)} pesanan | "
        f"**Dibatalkan (Cancelled):** {format_int(total_cancelled)} pesanan."
    )

    if filtered_conf.empty:
        st.warning("Tidak ada data pesanan terkonfirmasi untuk kombinasi filter yang dipilih.")
    else:
        col_left, col_right = st.columns(2)

        with col_left:
            st.markdown("#### Estimasi Omzet per Bulan")
            monthly = (
                filtered_conf.assign(bulan=filtered_conf["delivery_date_dt"].dt.strftime("%Y-%m"))
                .groupby("bulan", as_index=False)
                .agg(
                    jumlah_pesanan=("order_id", "count"),
                    total_unit=("total_qty", "sum"),
                    estimasi_omzet=("total_order_value", "sum"),
                )
            )
            fig, ax = plt.subplots(figsize=(6.5, 4.1))
            bars = ax.bar(monthly["bulan"], monthly["estimasi_omzet"] / 1e6, color=PALETTE["royal"], width=0.62)
            ax.set_ylabel("Estimasi Omzet (Rp Juta)")
            ax.set_xlabel("Bulan Kirim")
            ax.tick_params(axis="x", rotation=40)
            style_axes(ax, grid_axis="y")
            max_h = (monthly["estimasi_omzet"] / 1e6).max() if not monthly.empty else 1
            ax.set_ylim(0, max_h * 1.16)
            for bar in bars:
                h = bar.get_height()
                ax.text(
                    bar.get_x() + bar.get_width() / 2,
                    h + max_h * 0.025,
                    f"{h:.1f} jt",
                    ha="center",
                    fontsize=8.5,
                    color=PALETTE["ink"],
                    fontweight="bold",
                )
            plt.tight_layout()
            st.pyplot(fig)
            plt.close(fig)

        with col_right:
            st.markdown("#### Rata-rata Permintaan: Selasa vs Jumat & Minggu Gajian")
            sch_agg = (
                filtered_conf.groupby(["schedule_id", "delivery_date_dt", "day_of_week"], as_index=False)
                .agg(total_unit=("total_qty", "sum"))
            )
            sch_agg["periode"] = sch_agg["delivery_date_dt"].dt.date.apply(
                lambda d: "Minggu Gajian (25–5)" if is_payday_week(d) == 1 else "Minggu Reguler (6–24)"
            )
            day_order = [d for d in ["Selasa", "Jumat"] if d in sch_agg["day_of_week"].unique()]
            pivot_day = (
                sch_agg.groupby(["day_of_week", "periode"])["total_unit"]
                .mean()
                .unstack(fill_value=0)
                .reindex(day_order)
            )
            col_order = [c for c in ["Minggu Reguler (6–24)", "Minggu Gajian (25–5)"] if c in pivot_day.columns]
            pivot_day = pivot_day[col_order]
            bar_color_map = {
                "Minggu Reguler (6–24)": PALETTE["cobalt"],
                "Minggu Gajian (25–5)": PALETTE["toast"],
            }
            fig2, ax2 = plt.subplots(figsize=(6.5, 4.1))
            pivot_day.plot(
                kind="bar",
                ax=ax2,
                color=[bar_color_map[c] for c in pivot_day.columns],
                width=0.62,
            )
            ax2.set_ylabel("Rata-rata Unit / Jadwal (pcs)")
            ax2.set_xlabel("Hari Pengiriman")
            ax2.tick_params(axis="x", rotation=0)
            style_axes(ax2, grid_axis="y")
            max_y2 = pivot_day.to_numpy().max() if pivot_day.size else 1
            ax2.set_ylim(0, max_y2 * 1.18)
            for container in ax2.containers:
                ax2.bar_label(container, fmt="%.1f", padding=3, fontsize=8.5, color=PALETTE["ink"])
            ax2.legend(title="Periode Tanggal", fontsize=8.5, frameon=True, facecolor=PALETTE["paper"])
            plt.tight_layout()
            st.pyplot(fig2)
            plt.close(fig2)

    with st.expander("📋 Ringkasan Total Data Keseluruhan (Tanpa Filter)"):
        all_conf = orders[orders["status"] == "confirmed"]
        curr_vals = {
            "confirmed": len(all_conf),
            "cancelled": int((orders["status"] == "cancelled").sum()),
            "pending": int((orders["status"] == "pending").sum()),
            "units": int(all_conf["total_qty"].sum()),
            "revenue": int(all_conf["total_order_value"].sum()),
        }
        rows_rekon = [
            ("Total Pesanan Terkonfirmasi", format_int(curr_vals["confirmed"]), format_int(REF_STATS["confirmed"]), curr_vals["confirmed"] == REF_STATS["confirmed"]),
            ("Total Pesanan Dibatalkan (Tidak Masuk Omzet)", format_int(curr_vals["cancelled"]), format_int(REF_STATS["cancelled"]), curr_vals["cancelled"] == REF_STATS["cancelled"]),
            ("Total Pesanan Menunggu (Belum Masuk Omzet)", format_int(curr_vals["pending"]), format_int(REF_STATS["pending"]), curr_vals["pending"] == REF_STATS["pending"]),
            ("Total Unit Terkonfirmasi (pcs/box)", format_int(curr_vals["units"]), format_int(REF_STATS["units"]), curr_vals["units"] == REF_STATS["units"]),
            ("Total Estimasi Omzet Terkonfirmasi", format_rp(curr_vals["revenue"]), format_rp(REF_STATS["revenue"]), curr_vals["revenue"] == REF_STATS["revenue"]),
        ]
        rekon_df = pd.DataFrame(
            [
                (lbl, c_val, r_val, "Sesuai Data Awal" if same else "Diperbarui dari CSV Baru")
                for lbl, c_val, r_val, same in rows_rekon
            ],
            columns=["Indikator", "Data Aktif Saat Ini", "Data Referensi Awal", "Keterangan"],
        )
        st.dataframe(rekon_df, use_container_width=True, hide_index=True)

# ==============================================================================
# TAB 2: PERFORMA PRODUK & KANAL
# ==============================================================================
with tab2:
    st.subheader("Performa Menu Produk, Kontribusi Best Seller & Kanal Pemesanan")

    items_merged = (
        order_items.merge(
            filtered_conf[["order_id", "source_channel", "shipping_method"]],
            on="order_id",
            how="inner",
        )
        .merge(products[["product_id", "product_name", "category", "is_best_seller"]], on="product_id", how="left")
    )
    items_merged = items_merged[items_merged["category"].isin(categories_selected)]

    if items_merged.empty:
        st.warning("Tidak ada item pesanan terkonfirmasi untuk filter produk atau tanggal saat ini.")
    else:
        prod_perf = (
            items_merged.groupby(["product_id", "product_name", "category", "is_best_seller"], as_index=False)
            .agg(total_unit=("quantity", "sum"), estimasi_omzet=("subtotal", "sum"))
            .sort_values("total_unit", ascending=False)
            .reset_index(drop=True)
        )

        bs_rev = prod_perf.loc[prod_perf["is_best_seller"], "estimasi_omzet"].sum()
        tot_rev_prod = prod_perf["estimasi_omzet"].sum()
        bs_share = (bs_rev / tot_rev_prod * 100) if tot_rev_prod > 0 else 0

        m1, m2, m3 = st.columns(3)
        m1.metric("Produk Terlaris (Unit)", prod_perf.iloc[0]["product_name"])
        m2.metric("Kontribusi Omzet Best Seller", f"{bs_share:.2f}%")
        m3.metric("Jumlah Menu Aktif Terfilter", f"{len(prod_perf)} produk")

        col_p1, col_p2 = st.columns(2)
        with col_p1:
            st.markdown("#### Peringkat Produk Berdasarkan Unit Terjual")
            top_plot = prod_perf.sort_values("total_unit", ascending=True)
            colors = [PALETTE["crust"] if bs else PALETTE["cobalt"] for bs in top_plot["is_best_seller"]]
            fig_p, ax_p = plt.subplots(figsize=(6.5, 5.5))
            bars_p = ax_p.barh(top_plot["product_name"], top_plot["total_unit"], color=colors, height=0.68)
            ax_p.set_xlabel("Total Unit Terjual (Cokelat = Best Seller, Biru = Reguler)")
            style_axes(ax_p, grid_axis="x")
            max_u = top_plot["total_unit"].max() if not top_plot.empty else 1
            ax_p.set_xlim(0, max_u * 1.15)
            ax_p.bar_label(bars_p, padding=4, fontsize=8, color=PALETTE["ink"])
            plt.tight_layout()
            st.pyplot(fig_p)
            plt.close(fig_p)

        with col_p2:
            st.markdown("#### Distribusi Kanal Pemesanan")
            ch_df = (
                filtered_conf.groupby("source_channel", as_index=False)
                .agg(jumlah_pesanan=("order_id", "count"), estimasi_omzet=("total_order_value", "sum"))
                .sort_values("jumlah_pesanan", ascending=False)
            )
            ch_palette = [PALETTE["royal"], PALETTE["toast"], PALETTE["cobalt"], PALETTE["crust"]]
            fig_c, ax_c = plt.subplots(figsize=(6.5, 5.5))
            bars_c = ax_c.bar(
                ch_df["source_channel"],
                ch_df["jumlah_pesanan"],
                color=ch_palette[: len(ch_df)],
                width=0.55,
            )
            ax_c.set_ylabel("Jumlah Pesanan Terkonfirmasi")
            ax_c.set_xlabel("Kanal Pemesanan")
            style_axes(ax_c, grid_axis="y")
            max_ch = ch_df["jumlah_pesanan"].max() if not ch_df.empty else 1
            ax_c.set_ylim(0, max_ch * 1.14)
            ax_c.bar_label(bars_c, padding=4, fontsize=9, color=PALETTE["ink"], fontweight="bold")
            plt.tight_layout()
            st.pyplot(fig_c)
            plt.close(fig_c)

        st.markdown("#### Rincian Performa per Produk")
        prod_show = prod_perf.copy()
        prod_show["is_best_seller"] = prod_show["is_best_seller"].map({True: "Ya", False: "Tidak"})
        prod_show["estimasi_omzet"] = prod_show["estimasi_omzet"].apply(format_rp)
        prod_show.columns = [
            "Kode Produk",
            "Nama Produk",
            "Kategori",
            "Best Seller",
            "Total Unit",
            "Estimasi Omzet",
        ]
        st.dataframe(prod_show, use_container_width=True, hide_index=True)

# ==============================================================================
# TAB 3: STOK BAHAN BAKU & ANALISIS WASTE
# ==============================================================================
with tab3:
    st.subheader("Pemantauan Stok Bahan Baku & Bahan Terbuang (Waste)")

    mov_filtered = movements.copy()
    mov_filtered["movement_date_dt"] = pd.to_datetime(mov_filtered["movement_date"], errors="coerce")
    mov_filtered = mov_filtered.dropna(subset=["movement_date_dt"])
    mov_filtered = mov_filtered[
        (mov_filtered["movement_date_dt"].dt.date >= start_dt)
        & (mov_filtered["movement_date_dt"].dt.date <= end_dt)
    ]

    latest_stock = (
        movements.sort_values(["movement_date", "movement_id"])
        .groupby("ingredient_id", as_index=False)
        .last()[["ingredient_id", "stock_after"]]
        .rename(columns={"stock_after": "stok_akhir"})
    )

    if mov_filtered.empty:
        st.info("Belum ada catatan mutasi stok pada rentang tanggal yang dipilih. Menampilkan saldo stok terakhir.")
        pivot_mov = pd.DataFrame(columns=["ingredient_id", "in", "used", "waste", "out"])
    else:
        pivot_mov = (
            mov_filtered.pivot_table(
                index="ingredient_id",
                columns="movement_type",
                values="quantity",
                aggfunc="sum",
                fill_value=0,
            )
            .reset_index()
        )
        for col in ["in", "used", "waste", "out"]:
            if col not in pivot_mov.columns:
                pivot_mov[col] = 0

    ing_summary = (
        ingredients.merge(pivot_mov[["ingredient_id", "in", "used", "waste", "out"]], on="ingredient_id", how="left")
        .merge(latest_stock, on="ingredient_id", how="left")
        .fillna(0)
    )
    ing_summary["waste_ratio_pct"] = np.where(
        ing_summary["used"] > 0, (ing_summary["waste"] / ing_summary["used"]) * 100, 0.0
    ).round(2)
    ing_summary["status_stok"] = np.where(
        ing_summary["stok_akhir"] <= ing_summary["min_stock_threshold"],
        "⚠️ Perlu Restock",
        "✅ Aman",
    )

    perishable_waste = ing_summary[ing_summary["is_perishable"]]["waste"].sum()
    total_waste = ing_summary["waste"].sum()
    low_stock_cnt = int((ing_summary["stok_akhir"] <= ing_summary["min_stock_threshold"]).sum())

    w1, w2, w3 = st.columns(3)
    w1.metric("Total Bahan Terpantau", f"{len(ing_summary)} bahan")
    w2.metric("Bahan di Bawah Batas Minimum", f"{low_stock_cnt} bahan")
    w3.metric(
        "Porsi Waste dari Bahan Mudah Rusak",
        f"{(perishable_waste / total_waste * 100 if total_waste > 0 else 0):.1f}%",
    )

    plot_waste = ing_summary.sort_values("waste_ratio_pct", ascending=True)
    fig_w, ax_w = plt.subplots(figsize=(9, 4.8))
    w_colors = [PALETTE["danger"] if p else PALETTE["sky"] for p in plot_waste["is_perishable"]]
    bars_w = ax_w.barh(plot_waste["ingredient_name"], plot_waste["waste_ratio_pct"], color=w_colors, height=0.68)
    ax_w.set_xlabel("Rasio Waste terhadap Pemakaian (%) — Merah = Mudah Rusak (Perishable)")
    style_axes(ax_w, grid_axis="x")
    max_w = plot_waste["waste_ratio_pct"].max() if not plot_waste.empty else 1
    ax_w.set_xlim(0, max(max_w * 1.16, 1.0))
    ax_w.bar_label(bars_w, fmt="%.2f%%", padding=4, fontsize=8, color=PALETTE["ink"])
    plt.tight_layout()
    st.pyplot(fig_w)
    plt.close(fig_w)

    st.markdown("#### Ringkasan Mutasi & Saldo Akhir Bahan Baku")
    ing_display = ing_summary.sort_values("waste_ratio_pct", ascending=False)[
        [
            "ingredient_id",
            "ingredient_name",
            "category",
            "unit",
            "is_perishable",
            "used",
            "waste",
            "waste_ratio_pct",
            "stok_akhir",
            "min_stock_threshold",
            "status_stok",
        ]
    ].copy()
    ing_display["is_perishable"] = ing_display["is_perishable"].map({True: "Ya", False: "Tidak"})
    for num_col in ["used", "waste", "stok_akhir", "min_stock_threshold"]:
        ing_display[num_col] = ing_display[num_col].apply(format_int)
    ing_display["waste_ratio_pct"] = ing_display["waste_ratio_pct"].map(lambda x: f"{x:.2f}%")
    ing_display.columns = [
        "Kode Bahan",
        "Nama Bahan",
        "Kategori",
        "Satuan",
        "Mudah Rusak",
        "Dipakai",
        "Terbuang",
        "Rasio Waste",
        "Stok Akhir",
        "Batas Minimum",
        "Status Stok",
    ]
    st.dataframe(ing_display, use_container_width=True, hide_index=True)

# ==============================================================================
# TAB 4: PERKIRAAN PERMINTAAN (MODEL RIDGE)
# ==============================================================================
with tab4:
    st.subheader("Simulasi Perkiraan Permintaan Jadwal Berikutnya")
    st.warning(
        "**Label Output: `perkiraan_model`** — Angka di bawah merupakan estimasi untuk membantu persiapan produksi H-2 "
        "berdasarkan pola pesanan historis, **bukan pesanan masuk aktual** dan tidak mengubah kapasitas slot secara otomatis."
    )

    model = load_demand_model()
    bc = metadata["baseline_comparison"]

    col_in1, col_in2, col_in3 = st.columns([1.1, 1.1, 1.2])
    with col_in1:
        target_date = st.date_input("Pilih Tanggal Kirim Target", value=date(2026, 12, 15))

    # Sinkronkan kapasitas default otomatis setiap kali hari pengiriman target berubah
    suggested_cap = 85 if target_date.weekday() == 4 else 65
    if st.session_state.get("last_pred_date") != target_date:
        st.session_state["last_pred_date"] = target_date
        st.session_state["pred_max_cap"] = suggested_cap

    with col_in2:
        max_cap = st.number_input(
            "Batas Kapasitas Slot (pcs)",
            min_value=10,
            max_value=300,
            step=5,
            key="pred_max_cap",
        )

    with col_in3:
        if target_date.weekday() == 4:
            day_name = "Jumat (Jadwal Rutin)"
        elif target_date.weekday() == 1:
            day_name = "Selasa (Jadwal Rutin)"
        else:
            day_name = "Di luar Selasa/Jumat (pola reguler)"
        payday_txt = "Ya (Tgl 25–5)" if is_payday_week(target_date) == 1 else "Tidak (Reguler)"
        st.markdown(
            f"""
            <div class="tewiwi-context-box">
                <strong>Hari Kirim:</strong> {day_name}<br>
                <strong>Minggu Gajian:</strong> {payday_txt}<br>
                <strong>Metode:</strong> Ridge Regression
            </div>
            """,
            unsafe_allow_html=True,
        )

    pred_df = predict_demand(model, metadata, products, history_snapshot, target_date, int(max_cap))
    total_pred_qty = int(pred_df["predicted_qty"].sum())
    util_pct = (total_pred_qty / max_cap * 100) if max_cap > 0 else 0.0
    total_est_val = int(pred_df["est_value_rp"].sum())

    if util_pct > 100:
        st.error(
            f"Perkiraan permintaan ({total_pred_qty} pcs) melebihi batas kapasitas slot ({max_cap} pcs). "
            "Pertimbangkan menyiapkan jadwal alternatif atau menyesuaikan batas produksi."
        )

    k1, k2, k3, k4 = st.columns(4)
    k1.metric("Total Perkiraan Permintaan", f"{format_int(total_pred_qty)} pcs")
    k2.metric("Estimasi Utilisasi Kapasitas", f"{util_pct:.1f}%")
    k3.metric("Estimasi Nilai Perkiraan", format_rp(total_est_val))
    k4.metric(
        "Rata-rata Selisih Prediksi (MAE)",
        f"{bc['model_mae']} unit",
        delta=f"-{bc['mae_improvement_pct']}% dibanding rata-rata biasa",
        delta_color="inverse",
    )

    st.markdown("#### Rincian Perkiraan Permintaan per Produk (`perkiraan_model`)")
    pred_display = pred_df[
        ["product_id", "product_name", "category", "is_best_seller", "predicted_qty", "predicted_qty_raw", "est_value_rp"]
    ].copy()
    pred_display["is_best_seller"] = pred_display["is_best_seller"].map({1: "Ya", 0: "Tidak"})
    pred_display["est_value_rp"] = pred_display["est_value_rp"].apply(format_rp)
    pred_display.columns = [
        "Kode Produk",
        "Nama Produk",
        "Kategori",
        "Best Seller",
        "Perkiraan Unit (Bulat)",
        "Perkiraan Mentah",
        "Estimasi Nilai",
    ]
    st.dataframe(pred_display, use_container_width=True, hide_index=True)

    with st.expander("📈 Ringkasan Evaluasi Perbandingan Model"):
        st.caption(
            f"Diukur menggunakan pembagian waktu kronologis (Latih: {metadata['train_period']} | Uji: {metadata['test_period']})."
        )
        eval_df = pd.DataFrame(metadata["evaluation_table"])
        st.dataframe(eval_df, use_container_width=True, hide_index=True)

