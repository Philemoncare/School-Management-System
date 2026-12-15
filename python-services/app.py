"""FastAPI sidecar for real-time QR codes and attendance analytics.

Environment:
  PYTHON_SERVICE_HOST (default 0.0.0.0)
  PYTHON_SERVICE_PORT (default 8001)
  PYTHON_SERVICE_API_KEY (optional shared secret; checked on /qr and /analytics)
  CORS_ORIGINS (comma separated, default *)
"""
from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import FastAPI, Header, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from analytics import analyze_attendance
from qr_generator import generate_qr_png, generate_qr_svg

API_KEY = (os.getenv("PYTHON_SERVICE_API_KEY") or "").strip()
VERSION = "1.0.0"

app = FastAPI(
    title="SchooMA Python Services",
    description="Real-time QR generation for student ID cards and pandas/matplotlib attendance analytics.",
    version=VERSION,
)

origins = [origin.strip() for origin in (os.getenv("CORS_ORIGINS") or "*").split(",") if origin.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins or ["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


def require_key(x_api_key: Optional[str]) -> None:
    if API_KEY and (x_api_key or "").strip() != API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing Python service API key.")


class AttendanceRecord(BaseModel):
    date: Optional[str] = None
    bucketDate: Optional[str] = None
    status: str = "PRESENT"
    source: str = "MANUAL"
    minutesLate: Optional[float] = None
    className: Optional[str] = None
    sectionName: Optional[str] = None
    subjectName: Optional[str] = None
    studentId: Optional[str] = None
    studentName: Optional[str] = None
    studentNumber: Optional[str] = None
    checkInTime: Optional[str] = None
    checkOutTime: Optional[str] = None


class AttendanceAnalyticsRequest(BaseModel):
    schoolName: Optional[str] = None
    period: str = "daily"
    timezone: Optional[str] = None
    filters: dict[str, Any] = Field(default_factory=dict)
    dataQuality: dict[str, Any] = Field(default_factory=dict)
    records: list[AttendanceRecord] = Field(default_factory=list)


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "schoolma-python",
        "version": VERSION,
        "capabilities": {"qr": True, "attendanceAnalytics": True},
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/qr")
def qr(
    data: str = Query(..., min_length=1, max_length=2048),
    size: int = Query(420, ge=64, le=2048),
    error_correction: str = Query("M", alias="errorCorrection"),
    format: str = Query("png"),
    x_api_key: Optional[str] = Header(default=None),
) -> Response:
    require_key(x_api_key)
    try:
        if format.lower() == "svg":
            svg = generate_qr_svg(data, error_correction=error_correction)
            return Response(
                content=svg,
                media_type="image/svg+xml",
                headers={"Cache-Control": "no-store"},
            )
        png = generate_qr_png(data, size=size, error_correction=error_correction)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return Response(
        content=png,
        media_type="image/png",
        headers={"Cache-Control": "no-store", "Content-Length": str(len(png))},
    )


@app.post("/analytics/attendance")
def attendance_analytics(
    payload: AttendanceAnalyticsRequest,
    x_api_key: Optional[str] = Header(default=None),
) -> dict[str, Any]:
    require_key(x_api_key)
    return analyze_attendance(payload.model_dump())


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "app:app",
        host=os.getenv("PYTHON_SERVICE_HOST", "0.0.0.0"),
        port=int(os.getenv("PYTHON_SERVICE_PORT", "8001")),
        reload=False,
    )
