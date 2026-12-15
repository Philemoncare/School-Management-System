"""Attendance analytics powered by pandas, numpy and matplotlib.

The FastAPI app posts the school's attendance records here; every chart is
rendered server-side with matplotlib (Agg backend) as a PNG data URL so the
dashboard and generated PDF reports use the exact same analysis.

Daily figures are based on one effective result per student per day. If an
automatic SYSTEM absence was later superseded by a manual or fingerprint entry,
the report counts the student once and explains the merged entries instead of
double-counting them.
"""
from __future__ import annotations

import base64
import io
from datetime import datetime, timezone
from typing import Any

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

STATUS_ORDER = [
    "PRESENT",
    "LATE",
    "ABSENT",
    "EXCUSED",
    "AUTHORIZED_ABSENCE",
    "LEFT_EARLY",
]
STATUS_LABELS = {
    "PRESENT": "Present",
    "LATE": "Late",
    "ABSENT": "Absent",
    "EXCUSED": "Excused",
    "AUTHORIZED_ABSENCE": "Authorized absence",
    "LEFT_EARLY": "Left early",
}
STATUS_PRIORITY = {
    "PRESENT": 6,
    "LATE": 5,
    "LEFT_EARLY": 4,
    "EXCUSED": 3,
    "AUTHORIZED_ABSENCE": 2,
    "ABSENT": 1,
}
ATTENDED_STATUSES = {"PRESENT", "LATE", "LEFT_EARLY"}
STATUS_COLORS = {
    "PRESENT": "#1F6B4F",
    "LATE": "#D97706",
    "ABSENT": "#C0392B",
    "EXCUSED": "#3B7DD8",
    "AUTHORIZED_ABSENCE": "#6B7280",
    "LEFT_EARLY": "#8B5CF6",
}
SOURCE_COLORS = {"MANUAL": "#2563EB", "BIOMETRIC": "#1F6B4F", "SYSTEM": "#9CA3AF"}
SOURCE_LABELS = {"MANUAL": "Manual roll call", "BIOMETRIC": "Fingerprint", "SYSTEM": "Automatic absence"}
FOREST = "#1F4D3A"
ACCENT = "#C97B4A"
MIN_CHRONIC_DAYS = 5


def _to_dataframe(records: list[dict[str, Any]]) -> pd.DataFrame:
    rows = []
    for record in records or []:
        if not isinstance(record, dict):
            continue
        date_value = record.get("date") or record.get("bucketDate")
        parsed = pd.to_datetime(date_value, errors="coerce", utc=True)
        if pd.isna(parsed):
            continue
        status = str(record.get("status") or "PRESENT").upper()
        source = str(record.get("source") or "MANUAL").upper()
        minutes_late = pd.to_numeric(record.get("minutesLate"), errors="coerce")
        rows.append(
            {
                "date": parsed.tz_convert("UTC").tz_localize(None),
                "day": parsed.strftime("%Y-%m-%d"),
                "status": status,
                "source": source,
                "minutes_late": float(minutes_late) if pd.notna(minutes_late) else 0.0,
                "class_name": str(record.get("className") or "Unassigned"),
                "section_name": str(record.get("sectionName") or ""),
                "subject_name": str(record.get("subjectName") or ""),
                "student_id": str(record.get("studentId") or "").strip(),
                "student_name": str(record.get("studentName") or "").strip() or "Unknown student",
                "student_number": str(record.get("studentNumber") or ""),
                "has_clock_out": bool(record.get("checkOutTime")) if record.get("checkInTime") else True,
            }
        )
    columns = [
        "date",
        "day",
        "status",
        "source",
        "minutes_late",
        "class_name",
        "section_name",
        "subject_name",
        "student_id",
        "student_name",
        "student_number",
        "has_clock_out",
    ]
    if not rows:
        return pd.DataFrame(columns=columns)
    frame = pd.DataFrame(rows)
    frame["attended"] = frame["status"].isin(ATTENDED_STATUSES)
    frame["week"] = frame["date"].dt.to_period("W").apply(lambda r: r.start_time.strftime("%Y-%m-%d"))
    frame["month"] = frame["date"].dt.strftime("%Y-%m")
    frame["weekday"] = frame["date"].dt.day_name()

    # Defensive roll-up: count each student once per day even if a caller
    # sends raw multi-session rows. Non-system entries beat SYSTEM absences.
    frame["_student_key"] = [
        student_id if student_id else f"row:{index}"
        for index, student_id in enumerate(frame["student_id"])
    ]
    frame["_rank"] = (
        frame["source"].map(lambda value: 0 if value == "SYSTEM" else 100)
        + frame["status"].map(STATUS_PRIORITY).fillna(0)
    )
    frame = (
        frame.sort_values("_rank", ascending=False)
        .drop_duplicates(subset=["_student_key", "day"], keep="first")
        .sort_values(["date", "student_name", "student_id"])
        .reset_index(drop=True)
        .drop(columns=["_student_key", "_rank"])
    )
    return frame


def _rate(numerator: float, denominator: float) -> float:
    if denominator <= 0:
        return 0.0
    return float(round((numerator / denominator) * 100.0, 1))


def _pretty_date(key: str) -> str:
    try:
        return datetime.strptime(key, "%Y-%m-%d").strftime("%d %b %Y").lstrip("0")
    except ValueError:
        return key


def _fig_to_data_url(fig: plt.Figure) -> str:
    buffer = io.BytesIO()
    fig.savefig(buffer, format="png", dpi=140, bbox_inches="tight", facecolor="white")
    plt.close(fig)
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")


def _style_axes(ax: plt.Axes) -> None:
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color("#D6D3CD")
    ax.spines["bottom"].set_color("#D6D3CD")
    ax.tick_params(colors="#57534E", labelsize=8)
    ax.grid(axis="y", color="#EFECE7", linewidth=0.8)
    ax.set_axisbelow(True)


def _bucket(frame: pd.DataFrame, column: str) -> list[dict[str, Any]]:
    if frame.empty:
        return []
    grouped = frame.groupby(column)
    rows = []
    for key, group in grouped:
        total = int(len(group))
        attended = int(group["attended"].sum())
        rows.append(
            {
                "key": str(key),
                "total": total,
                "present": int((group["status"] == "PRESENT").sum()),
                "late": int((group["status"] == "LATE").sum()),
                "absent": int((group["status"] == "ABSENT").sum()),
                "excused": int((group["status"] == "EXCUSED").sum()),
                "leftEarly": int((group["status"] == "LEFT_EARLY").sum()),
                "authorizedAbsence": int((group["status"] == "AUTHORIZED_ABSENCE").sum()),
                "attendanceRate": _rate(attended, total),
                "manual": int((group["source"] == "MANUAL").sum()),
                "biometric": int((group["source"] == "BIOMETRIC").sum()),
                "system": int((group["source"] == "SYSTEM").sum()),
            }
        )
    rows.sort(key=lambda row: row["key"])
    return rows


def analyze_attendance(payload: dict[str, Any]) -> dict[str, Any]:
    raw_input = payload.get("records") or []
    frame = _to_dataframe(raw_input)
    dq_input = payload.get("dataQuality") or {}
    raw_count = int(dq_input.get("rawRecordCount", len(raw_input)) or len(raw_input))
    superseded_count = int(
        dq_input.get("supersededRecordCount", max(0, raw_count - len(frame))) or 0
    )
    superseded_system = int(dq_input.get("supersededSystemRecords", 0) or 0)
    generated_at = datetime.now(timezone.utc).isoformat()
    if frame.empty:
        return {
            "engine": "python",
            "libraries": {
                "pandas": pd.__version__,
                "numpy": np.__version__,
                "matplotlib": matplotlib.__version__,
            },
            "generatedAt": generated_at,
            "recordCount": 0,
            "dataQuality": {
                "rawRecordCount": raw_count,
                "effectiveRecordCount": 0,
                "supersededRecordCount": superseded_count,
                "supersededSystemRecords": superseded_system,
                "daysCovered": 0,
                "uniqueStudents": 0,
            },
            "kpis": {
                "attendanceRate": 0,
                "presentRate": 0,
                "absenceRate": 0,
                "lateRate": 0,
                "averageMinutesLate": 0,
                "chronicStudents": 0,
                "chronicEvaluable": False,
                "chronicDaysRequired": MIN_CHRONIC_DAYS,
                "bestDay": None,
                "worstDay": None,
                "weeklyChange": None,
                "biometricShare": 0,
                "averageDailyRate": 0,
                "daysCovered": 0,
                "studentsCount": 0,
            },
            "insights": ["No attendance records matched the selected filters."],
            "statusDistribution": [],
            "sourceBreakdown": [],
            "classPerformance": [],
            "trend": {"daily": [], "weekly": [], "monthly": []},
            "weekdayLate": [],
            "topAbsentees": [],
            "charts": [],
        }

    total = int(len(frame))
    attended = int(frame["attended"].sum())
    present = int((frame["status"] == "PRESENT").sum())
    late = int((frame["status"] == "LATE").sum())
    absent = int((frame["status"] == "ABSENT").sum())
    excused = int((frame["status"] == "EXCUSED").sum())
    left_early = int((frame["status"] == "LEFT_EARLY").sum())
    authorized = int((frame["status"] == "AUTHORIZED_ABSENCE").sum())
    minutes_late = frame.loc[frame["status"] == "LATE", "minutes_late"]

    daily = _bucket(frame, "day")
    weekly = _bucket(frame, "week")
    monthly = _bucket(frame, "month")
    classes = _bucket(frame, "class_name")
    for row in classes:
        row["className"] = row["key"]
    days_covered = len(daily)
    students_count = int(frame.loc[frame["student_id"].str.len() > 0, "student_id"].nunique())

    status_distribution = []
    for status in STATUS_ORDER + sorted(set(frame["status"]) - set(STATUS_ORDER)):
        count = int((frame["status"] == status).sum())
        if count == 0 and status not in STATUS_ORDER:
            continue
        status_distribution.append(
            {
                "status": status,
                "label": STATUS_LABELS.get(status, status.replace("_", " ").title()),
                "count": count,
                "percentage": _rate(count, total),
                "color": STATUS_COLORS.get(status, "#9CA3AF"),
            }
        )

    source_breakdown = []
    for source in ["MANUAL", "BIOMETRIC", "SYSTEM"]:
        subset = frame[frame["source"] == source]
        source_breakdown.append(
            {
                "source": source,
                "label": SOURCE_LABELS[source],
                "total": int(len(subset)),
                "present": int((subset["status"] == "PRESENT").sum()),
                "late": int((subset["status"] == "LATE").sum()),
                "absent": int((subset["status"] == "ABSENT").sum()),
                "excused": int((subset["status"] == "EXCUSED").sum()),
                "attendanceRate": _rate(int(subset["attended"].sum()), int(len(subset))),
            }
        )

    weekday_order = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    late_frame = frame[frame["status"] == "LATE"]
    weekday_late = []
    for day in weekday_order:
        subset = late_frame[late_frame["weekday"] == day]
        count = int(len(subset))
        total_minutes = float(subset["minutes_late"].sum()) if count else 0.0
        weekday_late.append(
            {
                "weekday": day,
                "count": count,
                "totalMinutesLate": round(total_minutes, 1),
                "averageMinutesLate": round(total_minutes / count, 1) if count else 0.0,
            }
        )

    student_stats = []
    if frame["student_id"].str.len().gt(0).any():
        grouped = frame[frame["student_id"].str.len() > 0].groupby(
            ["student_id", "student_name", "student_number", "class_name"], dropna=False
        )
        for (student_id, student_name, student_number, class_name), group in grouped:
            total_days = int(len(group))
            absences = int((group["status"] == "ABSENT").sum())
            lates = int((group["status"] == "LATE").sum())
            attended_count = int(group["attended"].sum())
            absence_rate = _rate(absences, total_days)
            evaluable = total_days >= MIN_CHRONIC_DAYS
            student_stats.append(
                {
                    "studentId": str(student_id),
                    "studentName": str(student_name),
                    "studentNumber": str(student_number),
                    "className": str(class_name),
                    "totalRecords": total_days,
                    "present": int((group["status"] == "PRESENT").sum()),
                    "late": lates,
                    "absences": absences,
                    "excused": int((group["status"] == "EXCUSED").sum()),
                    "attendanceRate": _rate(attended_count, total_days),
                    "absenceRate": absence_rate,
                    "chronicEvaluable": evaluable,
                    "chronic": bool(evaluable and (absences >= 3 or absence_rate >= 20.0)),
                }
            )
    top_absentees = sorted(student_stats, key=lambda row: (-row["absences"], -row["absenceRate"]))[:15]
    chronic_students = [row for row in student_stats if row["chronic"]]
    chronic_evaluable = any(row["chronicEvaluable"] for row in student_stats)

    rates = [row["attendanceRate"] for row in daily]
    best_day = max(daily, key=lambda row: row["attendanceRate"]) if len(daily) >= 2 else None
    worst_day = min(daily, key=lambda row: row["attendanceRate"]) if len(daily) >= 2 else None
    weekly_change: float | None = None
    if len(weekly) >= 2:
        weekly_change = round(weekly[-1]["attendanceRate"] - weekly[-2]["attendanceRate"], 1)
    manual_count = int((frame["source"] == "MANUAL").sum())
    biometric_count = int((frame["source"] == "BIOMETRIC").sum())
    system_count = int((frame["source"] == "SYSTEM").sum())
    biometric_share = _rate(biometric_count, manual_count + biometric_count)

    status_counts = {row["status"]: row["count"] for row in status_distribution}
    kpis = {
        "attendanceRate": _rate(attended, total),
        "presentRate": _rate(present, total),
        "absenceRate": _rate(absent, total),
        "lateRate": _rate(late, total),
        "leftEarlyRate": _rate(left_early, total),
        "excusedRate": _rate(excused + authorized, total),
        "averageMinutesLate": round(float(minutes_late.mean()), 1) if len(minutes_late) else 0.0,
        "chronicStudents": len(chronic_students),
        "chronicEvaluable": chronic_evaluable,
        "chronicDaysRequired": MIN_CHRONIC_DAYS,
        "bestDay": {"date": best_day["key"], "rate": best_day["attendanceRate"]} if best_day else None,
        "worstDay": {"date": worst_day["key"], "rate": worst_day["attendanceRate"]} if worst_day else None,
        "weeklyChange": weekly_change,
        "biometricShare": biometric_share,
        "averageDailyRate": round(float(np.mean(rates)), 1) if rates else 0.0,
        "rateVolatility": round(float(np.std(rates)), 1) if len(rates) > 1 else 0.0,
        "daysCovered": days_covered,
        "studentsCount": students_count,
    }

    insights: list[str] = []
    rate = kpis["attendanceRate"]
    if days_covered == 1:
        day_label = _pretty_date(daily[0]["key"])
        if total == students_count:
            insights.append(
                f"On {day_label}, {attended} of {total} students attended ({rate}% attendance rate)."
            )
        else:
            insights.append(
                f"On {day_label}, {attended} of {total} student-day records were attended ({rate}%)."
            )
    else:
        insights.append(
            f"Attendance rate is {rate}% across {total} student-day records over {days_covered} days ({attended} attended)."
        )
    if rate < 85:
        insights.append(f"This is {round(85 - rate, 1)} percentage points below the 85% school target.")
    elif rate >= 85 and days_covered > 1:
        insights.append("This meets or exceeds the 85% school target.")

    if superseded_count > 0:
        if superseded_system > 0:
            insights.append(
                f"{superseded_count} earlier or duplicate entries ({superseded_system} automatic absence marks) were merged with later attendance; each student is counted once per day."
            )
        else:
            insights.append(
                f"{superseded_count} duplicate entries were merged; each student is counted once per day."
            )

    if weekly_change is not None and abs(weekly_change) > 0.5:
        if weekly_change > 0:
            insights.append(
                f"Attendance improved by {weekly_change} percentage points compared with the previous week."
            )
        else:
            insights.append(
                f"Attendance dropped by {abs(weekly_change)} percentage points compared with the previous week."
            )
    if best_day and worst_day:
        if best_day["key"] == worst_day["key"] or best_day["attendanceRate"] == worst_day["attendanceRate"]:
            insights.append(
                f"Attendance was steady at {best_day['attendanceRate']}% each day across {days_covered} days."
            )
        else:
            insights.append(
                f"Highest attendance was on {_pretty_date(best_day['key'])} ({best_day['attendanceRate']}%); lowest was on {_pretty_date(worst_day['key'])} ({worst_day['attendanceRate']}%)."
            )
    elif days_covered == 1:
        insights.append(
            "Best/weakest day comparison and weekly change need at least 2 recorded days or weeks."
        )

    peak_late_day = max(weekday_late, key=lambda row: row["count"]) if weekday_late else None
    if peak_late_day and peak_late_day["count"] > 0:
        insights.append(
            f"{peak_late_day['weekday']} has the most late arrivals ({peak_late_day['count']}), averaging {peak_late_day['averageMinutesLate']} minutes late."
        )
    if chronic_evaluable and chronic_students:
        insights.append(
            f"{len(chronic_students)} student(s) are flagged as chronic absentees (3+ absences or 20%+ absence rate over {MIN_CHRONIC_DAYS}+ recorded days)."
        )
    elif not chronic_evaluable:
        insights.append(
            f"Chronic absence is not assessed yet; it needs at least {MIN_CHRONIC_DAYS} recorded school days per student."
        )
    if left_early or authorized:
        insights.append(
            f"Records include {left_early} early departure(s) and {authorized} authorised absence(s), tracked separately from unexcused absence."
        )
    if not frame["has_clock_out"].all():
        missing = int((~frame["has_clock_out"]).sum())
        insights.append(f"{missing} attendance record(s) are missing a clock-out time.")

    # ---------- charts (matplotlib, server rendered) ----------
    charts: list[dict[str, Any]] = []
    plt.rcParams.update({"font.family": "DejaVu Sans", "axes.titlesize": 10, "axes.titleweight": "bold"})

    if total > 0:
        shown = [row for row in status_distribution if row["count"] > 0]
        fig, ax = plt.subplots(figsize=(6.4, max(2.8, 0.5 * len(shown) + 1.6)))
        labels = [row["label"] for row in shown]
        values = [row["count"] for row in shown]
        colors = [row["color"] for row in shown]
        y_positions = list(range(len(labels)))
        bars = ax.barh(y_positions, values, color=colors, height=0.58)
        _style_axes(ax)
        ax.grid(axis="x", color="#EFECE7", linewidth=0.8)
        ax.grid(axis="y", visible=False)
        ax.set_yticks(y_positions)
        ax.set_yticklabels(labels)
        ax.invert_yaxis()
        max_value = max(values) if values else 1
        ax.set_xlim(0, max_value * 1.28)
        ax.set_xlabel("Student-day records", color="#57534E")
        ax.set_title("Attendance by status", color="#1C1917", loc="left")
        for bar, row in zip(bars, shown):
            ax.text(
                bar.get_width() + max_value * 0.02,
                bar.get_y() + bar.get_height() / 2,
                f"{row['count']} ({row['percentage']}%)",
                va="center",
                fontsize=8,
                color="#44403C",
            )
        charts.append(
            {
                "key": "status",
                "title": "Attendance by status",
                "description": "How many student-day records fall into each attendance status.",
                "image": _fig_to_data_url(fig),
            }
        )

    if len(daily) >= 2:
        fig, ax = plt.subplots(figsize=(7.2, 3.2))
        x = list(range(len(daily)))
        y = [row["attendanceRate"] for row in daily]
        ax.plot(x, y, color=FOREST, linewidth=2.2, marker="o", markersize=4, label="Attendance rate")
        ax.fill_between(x, y, color=FOREST, alpha=0.10)
        ax.axhline(85, color=ACCENT, linestyle="--", linewidth=1, label="85% target")
        _style_axes(ax)
        step = max(1, int(np.ceil(len(daily) / 8)))
        tick_positions = x[::step]
        ax.set_xticks(tick_positions)
        ax.set_xticklabels(
            [pd.to_datetime(daily[i]["key"]).strftime("%d %b") for i in tick_positions],
            rotation=30 if len(tick_positions) > 4 else 0,
            ha="right" if len(tick_positions) > 4 else "center",
        )
        ax.set_ylim(0, 110)
        ax.set_ylabel("Attendance rate (%)", color="#57534E")
        ax.set_title("Daily attendance rate", color="#1C1917", loc="left")
        ax.legend(frameon=False, fontsize=8, loc="upper right", ncol=2)
        charts.append(
            {
                "key": "dailyTrend",
                "title": "Daily attendance rate",
                "description": "Each student is counted once per day; the dashed line is the 85% school target.",
                "image": _fig_to_data_url(fig),
            }
        )

    if classes and len(classes) > 1:
        sorted_classes = sorted(classes, key=lambda row: row["attendanceRate"])
        fig, ax = plt.subplots(figsize=(6.8, max(3.0, 0.42 * len(sorted_classes) + 1.2)))
        names = [row["className"] for row in sorted_classes]
        vals = [row["attendanceRate"] for row in sorted_classes]
        colors = ["#C0392B" if value < 75 else ACCENT if value < 85 else FOREST for value in vals]
        bars = ax.barh(names, vals, color=colors, height=0.6)
        _style_axes(ax)
        ax.grid(axis="x", color="#EFECE7", linewidth=0.8)
        ax.grid(axis="y", visible=False)
        ax.set_xlim(0, 112)
        ax.set_xlabel("Attendance rate (%)", color="#57534E")
        ax.set_title("Attendance rate by class", color="#1C1917", loc="left")
        for bar, value in zip(bars, vals):
            ax.text(bar.get_width() + 1, bar.get_y() + bar.get_height() / 2, f"{value}%", va="center", fontsize=8, color="#44403C")
        charts.append(
            {
                "key": "classComparison",
                "title": "Class comparison",
                "description": "Attendance rate per class; red marks classes below 75%.",
                "image": _fig_to_data_url(fig),
            }
        )

    if any(row["count"] > 0 for row in weekday_late):
        fig, ax = plt.subplots(figsize=(6.4, 3.0))
        names = [row["weekday"][:3] for row in weekday_late]
        counts = [row["count"] for row in weekday_late]
        bars = ax.bar(names, counts, color=ACCENT, width=0.58)
        _style_axes(ax)
        ax.set_ylabel("Late arrivals", color="#57534E")
        ax.set_title("Late arrivals by weekday", color="#1C1917", loc="left")
        for bar, row in zip(bars, weekday_late):
            if row["count"]:
                ax.text(bar.get_x() + bar.get_width() / 2, bar.get_height(), f"{row['count']} ({row['averageMinutesLate']}m)", ha="center", va="bottom", fontsize=7, color="#44403C")
        charts.append(
            {
                "key": "lateWeekday",
                "title": "Late arrivals by weekday",
                "description": "Number of late arrivals and average minutes late per weekday.",
                "image": _fig_to_data_url(fig),
            }
        )

    source_counts = [
        ("MANUAL", manual_count),
        ("BIOMETRIC", biometric_count),
        ("SYSTEM", system_count),
    ]
    non_zero_sources = [
        (source, value) for source, value in source_counts if value > 0
    ]
    if non_zero_sources:
        fig, ax = plt.subplots(figsize=(6.0, 3.3))
        values = [value for _, value in non_zero_sources]
        colors = [SOURCE_COLORS[source] for source, _ in non_zero_sources]
        wedges, _, autotexts = ax.pie(
            values,
            colors=colors,
            autopct=lambda pct: f"{pct:.1f}%" if pct >= 6 else "",
            startangle=90,
            pctdistance=0.79,
            wedgeprops={"width": 0.42, "edgecolor": "white"},
            textprops={"fontsize": 8, "color": "white", "fontweight": "bold"},
        )
        legend_labels = [
            f"{SOURCE_LABELS[source]}: {value} ({_rate(value, sum(values))}%)"
            for source, value in non_zero_sources
        ]
        ax.legend(
            wedges,
            legend_labels,
            loc="lower center",
            bbox_to_anchor=(0.5, -0.2),
            ncol=2 if len(non_zero_sources) <= 2 else 3,
            frameon=False,
            fontsize=7.5,
            handlelength=1.0,
            columnspacing=1.0,
        )
        ax.set_title("Final capture method", color="#1C1917", loc="left")
        charts.append(
            {
                "key": "sourceMix",
                "title": "How attendance was captured",
                "description": "Capture method of the final effective record for each student-day.",
                "image": _fig_to_data_url(fig),
            }
        )

    if len(weekly) > 1:
        fig, ax = plt.subplots(figsize=(6.8, 3.0))
        vals = [row["attendanceRate"] for row in weekly]
        ax.plot(range(len(weekly)), vals, color=ACCENT, linewidth=2.2, marker="s", markersize=4)
        _style_axes(ax)
        step = max(1, int(np.ceil(len(weekly) / 8)))
        tick_positions = list(range(len(weekly)))[::step]
        ax.set_xticks(tick_positions)
        ax.set_xticklabels(
            [f"wk {pd.to_datetime(weekly[i]['key']).strftime('%d %b')}" for i in tick_positions],
            rotation=30 if len(tick_positions) > 4 else 0,
            ha="right" if len(tick_positions) > 4 else "center",
            fontsize=7,
        )
        ax.set_ylim(0, 110)
        ax.set_ylabel("Attendance rate (%)", color="#57534E")
        ax.set_title("Weekly attendance rate", color="#1C1917", loc="left")
        charts.append(
            {
                "key": "weeklyTrend",
                "title": "Weekly trend",
                "description": "Attendance rate aggregated by week (each student once per day).",
                "image": _fig_to_data_url(fig),
            }
        )

    return {
        "engine": "python",
        "libraries": {
            "pandas": pd.__version__,
            "numpy": np.__version__,
            "matplotlib": matplotlib.__version__,
        },
        "generatedAt": generated_at,
        "recordCount": total,
        "dataQuality": {
            "rawRecordCount": raw_count,
            "effectiveRecordCount": total,
            "supersededRecordCount": superseded_count,
            "supersededSystemRecords": superseded_system,
            "daysCovered": days_covered,
            "uniqueStudents": students_count,
        },
        "kpis": kpis,
        "insights": insights,
        "statusDistribution": status_distribution,
        "sourceBreakdown": source_breakdown,
        "classPerformance": classes,
        "trend": {"daily": daily, "weekly": weekly, "monthly": monthly},
        "weekdayLate": weekday_late,
        "topAbsentees": top_absentees,
        "chronicStudents": chronic_students[:50],
        "charts": charts,
        "statusCounts": status_counts,
    }
