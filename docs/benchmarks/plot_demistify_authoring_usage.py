"""Plot historical Luna pairs and the tracked Project Overview trials."""

from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib.axes import Axes
from matplotlib.ticker import StrMethodFormatter
from pydantic import BaseModel, Field


class Counts(BaseModel):
    reader_source_tokens: int = Field(alias="readerSourceTokens", ge=0)
    output_tokens: int = Field(alias="outputTokens", ge=0)


class HistoricalRun(Counts):
    model: str
    effort: str
    approach: str


class HistoricalBenchmark(BaseModel):
    runs: list[HistoricalRun]


class Stage(Counts):
    stage: str


class TrialRun(BaseModel):
    model: str
    effort: str
    stages: list[Stage]


class Cohort(BaseModel):
    fixture: str
    date: str
    library_version: str = Field(alias="libraryVersion")
    runs: list[TrialRun]


class UsageTracker(BaseModel):
    cohorts: list[Cohort]


GRAY = "#6b778c"
TEAL = "#05756b"
NAVY = "#172633"


def draw_bars(axis: Axes, title: str, values: list[int], colors: list[str]) -> None:
    bars = axis.bar(range(len(values)), values, width=0.66, color=colors, zorder=3)  # pyright: ignore[reportUnknownMemberType]
    _ = axis.bar_label(  # pyright: ignore[reportUnknownMemberType]
        bars, labels=[f"{value:,}" for value in values], padding=4, color=NAVY
    )
    _ = axis.set_title(title, loc="left", color=NAVY, fontweight="bold")  # pyright: ignore[reportUnknownMemberType]
    _ = axis.set_ylim(0, max(values) * 1.24)
    axis.yaxis.set_major_formatter(StrMethodFormatter("{x:,.0f}"))
    axis.grid(axis="y", color="#e2e8ed", zorder=0)  # pyright: ignore[reportUnknownMemberType]
    axis.tick_params(axis="both", length=0, pad=8, colors=NAVY)  # pyright: ignore[reportUnknownMemberType]
    for spine in axis.spines.values():
        spine.set_visible(False)


def main() -> None:
    directory = Path(__file__).resolve().parent
    historical = HistoricalBenchmark.model_validate_json(
        (directory / "demistify-authoring-2026-10-17.json").read_text()
    )
    tracker = UsageTracker.model_validate_json(
        (directory / "demistify-authoring-usage.json").read_text()
    )
    historical_by_condition = {
        (run.effort, run.approach): run
        for run in historical.runs
        if run.model == "Luna"
    }
    luna = [
        historical_by_condition[effort, approach]
        for effort in ("high", "xhigh")
        for approach in ("raw-html-css-js", "demistify")
    ]
    overview_cohorts = [
        cohort for cohort in tracker.cohorts if cohort.fixture == "project-overview"
    ]
    stages = [
        (cohort, run, stage)
        for cohort in overview_cohorts
        for run in cohort.runs
        for stage in run.stages
    ]

    figure_width = max(11.5, 6 + 1.45 * len(stages))
    figure = plt.figure(figsize=(figure_width, 8.2), facecolor="white")  # pyright: ignore[reportUnknownMemberType]
    figure.subplots_adjust(
        left=0.10, right=0.97, top=0.82, bottom=0.12, wspace=0.32, hspace=0.85
    )
    _ = figure.text(  # pyright: ignore[reportUnknownMemberType]
        0.10,
        0.955,
        "Demistify authoring usage",
        fontsize=22,
        fontweight="bold",
        color=NAVY,
    )
    _ = figure.text(  # pyright: ignore[reportUnknownMemberType]
        0.10,
        0.92,
        "Session recovery compares approaches at fixed effort. Project Overview shows stages of a separate run.",
        fontsize=11,
        color=GRAY,
    )
    _ = figure.text(  # pyright: ignore[reportUnknownMemberType]
        0.10, 0.87, "Luna · Session recovery · Demistify 1.2.0", fontsize=13, color=NAVY
    )
    _ = figure.text(0.10, 0.45, "Project Overview trials", fontsize=13, color=NAVY)  # pyright: ignore[reportUnknownMemberType]

    historical_labels = [
        "High\nRaw",
        "High\nDemistify",
        "Xhigh\nRaw",
        "Xhigh\nDemistify",
    ]
    source_axis = figure.add_subplot(2, 2, 1)
    output_axis = figure.add_subplot(2, 2, 2)
    draw_bars(
        source_axis,
        "Reader source tokens",
        [run.reader_source_tokens for run in luna],
        [GRAY, TEAL] * 2,
    )
    draw_bars(
        output_axis,
        "Model output tokens",
        [run.output_tokens for run in luna],
        [GRAY, TEAL] * 2,
    )
    for axis in (source_axis, output_axis):
        _ = axis.set_xticks(range(len(historical_labels)), historical_labels)  # pyright: ignore[reportUnknownMemberType]

    trial_labels = [
        f"{run.model} {run.effort} · {cohort.library_version}\n{stage.stage}\n{cohort.date}"
        for cohort, run, stage in stages
    ]
    trial_colors = [
        GRAY if stage.stage == "First handback" else TEAL for _, _, stage in stages
    ]
    trial_source = figure.add_subplot(2, 2, 3)
    trial_output = figure.add_subplot(2, 2, 4)
    draw_bars(
        trial_source,
        "Reader source tokens",
        [stage.reader_source_tokens for _, _, stage in stages],
        trial_colors,
    )
    draw_bars(
        trial_output,
        "Cumulative model output tokens",
        [stage.output_tokens for _, _, stage in stages],
        trial_colors,
    )
    for axis in (trial_source, trial_output):
        _ = axis.set_xticks(range(len(trial_labels)), trial_labels)  # pyright: ignore[reportUnknownMemberType]

    _ = figure.text(  # pyright: ignore[reportUnknownMemberType]
        0.10,
        0.035,
        "One run per condition in the historical benchmark. Project Overview handbacks are stages of a run.",
        fontsize=10,
        color=GRAY,
    )
    figure.savefig(  # pyright: ignore[reportUnknownMemberType]
        directory / "demistify-authoring-usage.png", dpi=160, facecolor="white"
    )
    plt.close(figure)


if __name__ == "__main__":
    main()
