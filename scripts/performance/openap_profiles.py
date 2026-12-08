"""
Build src/lib/performance/data/openapProfiles.json from OpenAP (https://openap.dev,
LGPL-3.0): one planning profile per aircraft type OpenAP models.

Each stage is flown with OpenAP's own default trajectory (its WRAP kinematic model, fitted
to ADS-B flights) and its fuel model (ICAO engine emissions databank), at a mass halfway
between the operating empty weight and the maximum takeoff weight. The averages over the
stage become the profile's speed, vertical speed and fuel flow:
  climb    from the first climbing sample to the cruise altitude
  cruise   level at OpenAP's default cruise altitude and Mach
  descent  from the cruise altitude to the last descending sample
No figure is invented here; everything is OpenAP's output at its defaults.

Run:  python3 -m venv .venv && .venv/bin/pip install openap==2.4
      .venv/bin/python -I scripts/performance/openap_profiles.py
"""

import json
import os
import sys
import warnings

warnings.filterwarnings("ignore")

from importlib.metadata import version  # noqa: E402

from openap import FuelFlow, prop  # noqa: E402
from openap.gen import FlightGenerator  # noqa: E402

KG_TO_LB = 2.20462
M_TO_FT = 3.28084
M_TO_NM = 1 / 1852
MPS_TO_KT = 1 / 0.514444
# Jet A at the dispatch planning density, kg per litre (OpenAP gives capacity in litres).
JET_A_KG_PER_L = 0.8
STEP_S = 5

OUT = os.path.join(
    os.path.dirname(__file__), "..", "..", "src", "lib", "performance", "data", "openapProfiles.json"
)


def stage(rows, mass, ff):
    """Distance-weighted averages over a run of trajectory samples."""
    t = rows["t"].to_numpy()
    seconds = float(t[-1] - t[0])
    distance_m = float(rows["s"].iloc[-1] - rows["s"].iloc[0])
    climb_m = float(rows["h"].iloc[-1] - rows["h"].iloc[0])
    tas_kt = rows["v"].to_numpy() * MPS_TO_KT
    alt_ft = rows["h"].to_numpy() * M_TO_FT
    vs_fpm = rows["vs"].to_numpy() * M_TO_FT * 60
    flow = ff.enroute(mass=mass, tas=tas_kt, alt=alt_ft, vs=vs_fpm)  # kg/s
    fuel_kg = float(sum(flow[:-1]) * STEP_S)
    hours = seconds / 3600
    return {
        "speedKt": round(distance_m * M_TO_NM / hours, 1),
        "verticalSpeedFpm": round(abs(climb_m) * M_TO_FT / (seconds / 60)),
        "fuelFlowLbsPerHour": round(fuel_kg * KG_TO_LB / hours),
        "distanceNm": round(distance_m * M_TO_NM, 1),
        "minutes": round(seconds / 60, 1),
    }


def lbs(kg):
    """A weight OpenAP gives in kg, in pounds; None when it gives none."""
    return round(kg * KG_TO_LB) if kg else None


def profile(code):
    ac = prop.aircraft(code)
    fg = FlightGenerator(code)
    ff = FuelFlow(code)
    mass = (ac["oew"] + ac["mtow"]) / 2

    cl = fg.climb(dt=STEP_S)
    cruise_alt_ft = round(float(cl["alt_cr"].iloc[0]), -2)
    cl = cl[cl["vs"] > 0]

    de = fg.descent(dt=STEP_S, withcr=False, alt_cr=cruise_alt_ft)
    de = de[de["vs"] < 0]

    cr = fg.cruise(dt=STEP_S, alt_cr=cruise_alt_ft, range_cr=500)
    cr_tas_kt = float(cr["v"].mean()) * MPS_TO_KT
    cr_flow = float(ff.enroute(mass=mass, tas=cr_tas_kt, alt=cruise_alt_ft, vs=0))
    idle_flow = float(ff.at_thrust(0))

    return {
        "name": ac["aircraft"],
        "engine": ac["engine"]["default"],
        "fuelType": "jet",
        "usableFuelLbs": round(ac["mfc"] * JET_A_KG_PER_L * KG_TO_LB),
        "massLbs": round(mass * KG_TO_LB),
        "cruiseAltitudeFt": cruise_alt_ft,
        "climb": stage(cl, mass, ff),
        "cruise": {"speedKt": round(cr_tas_kt, 1), "fuelFlowLbsPerHour": round(cr_flow * 3600 * KG_TO_LB)},
        "descent": stage(de, mass, ff),
        "idleFuelFlowLbsPerHour": round(idle_flow * 3600 * KG_TO_LB),
        "weights": {
            "emptyLbs": lbs(ac.get("oew")),
            "maxTakeoffLbs": lbs(ac.get("mtow")),
            "maxLandingLbs": lbs(ac.get("mlw")),
            "maxZeroFuelLbs": lbs(ac.get("mzfw")),
        },
    }


def main():
    out = {"source": f"OpenAP {version('openap')}", "profiles": {}}
    for code in sorted(prop.available_aircraft(use_synonym=False)):
        try:
            out["profiles"][code.upper()] = profile(code)
        except Exception as e:  # a type OpenAP cannot fly is left out, never filled in
            print(f"skip {code}: {e}", file=sys.stderr)
    with open(OUT, "w") as f:
        json.dump(out, f, indent=2)
        f.write("\n")
    print(f"{len(out['profiles'])} profiles -> {os.path.normpath(OUT)}")


main()
