"""Public aggregate research exports, independent of inference contracts."""

from datetime import date
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import Field, field_validator, model_validator

from app.contracts import Contract

Text = Annotated[str, Field(min_length=1, max_length=4000, pattern=r"\S")]
Identifier = Annotated[str, Field(min_length=1, max_length=80, pattern=r"^[a-zA-Z0-9_.-]+$")]
Refs = Annotated[list[Identifier], Field(min_length=1, max_length=30)]
Origin = Literal["paper", "group"]
Count = Annotated[int, Field(ge=0, le=1_000_000_000)]


class ResearchCitation(Contract):
    id: Identifier
    title: Text
    url: Annotated[str, Field(max_length=2048)]
    locator: Text

    @field_validator("url")
    @classmethod
    def public_url(cls, value: str) -> str:
        parsed = urlsplit(value)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError("A source must have an inspectable HTTPS reference.")
        return value


class ResearchRelease(Contract):
    # Publisher attestation, not academic approval or independent verification.
    permission: Literal["public_aggregate"]
    reviewed_by: Text
    reviewed_at: Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]

    @field_validator("reviewed_at")
    @classmethod
    def calendar_date(cls, value: str) -> str:
        date.fromisoformat(value)
        return value


class ResearchSetting(Contract):
    name: Text
    value: Text


class ResearchSection(Contract):
    key: Literal[
        "overview",
        "methodology",
        "features",
        "threat_model",
        "reproduction",
        "contribution",
        "limitations",
        "reproducibility",
    ]
    origin: Origin
    title: Text
    paragraphs: Annotated[list[Text], Field(min_length=1, max_length=20)]
    source_ids: Refs
    configuration: Annotated[list[ResearchSetting], Field(max_length=40)] = []


class ResearchDataset(Contract):
    id: Identifier
    name: Text
    version: Identifier
    origin: Origin
    availability: Literal["available", "restricted", "pending"]
    description: Text
    source_ids: Refs
    size: Count | None = None
    annotation: Text | None = None
    quality: Text | None = None
    duplicates: Count | None = None


class ResearchModel(Contract):
    id: Identifier
    name: Text
    version: Identifier
    origin: Origin
    description: Text
    labels: Annotated[list[Text], Field(min_length=1, max_length=30)]
    source_ids: Refs


class ResearchMetric(Contract):
    id: Identifier
    name: Text
    definition: Text
    unit: Literal["fraction", "percent", "count", "ms"]
    averaging: Literal["macro", "micro", "weighted", "per_class", "not_applicable"]
    class_label: Text | None = None

    @model_validator(mode="after")
    def class_context(self):
        if (self.averaging == "per_class") != (self.class_label is not None):
            raise ValueError("Per-class metrics require an explicit label.")
        return self


class ResearchScore(Contract):
    metric_id: Identifier
    value: Annotated[float, Field(ge=0, allow_inf_nan=False)]


class ResearchMatrix(Contract):
    orientation: Literal["rows_actual_columns_predicted"]
    labels: Annotated[list[Text], Field(min_length=1, max_length=30)]
    counts: Annotated[list[list[Count]], Field(min_length=1, max_length=30)]


class ResearchModelResult(Contract):
    model_id: Identifier
    scores: Annotated[list[ResearchScore], Field(max_length=40)]
    confusion_matrix: ResearchMatrix | None = None


class ResearchEvaluation(Contract):
    id: Identifier
    title: Text
    origin: Origin
    dataset_id: Identifier
    split: Text
    protocol: Text
    # How the evaluated system obtained its external evidence (e.g. live or cached).
    evidence: Text | None = None
    sample_size: Annotated[int, Field(gt=0, le=1_000_000_000)]
    source_ids: Refs
    metrics: Annotated[list[ResearchMetric], Field(min_length=1, max_length=40)]
    results: Annotated[list[ResearchModelResult], Field(min_length=1, max_length=20)]


class ResearchBin(Contract):
    label: Text
    count: Count


class ResearchDistribution(Contract):
    id: Identifier
    title: Text
    kind: Literal["class", "feature"]
    dataset_id: Identifier
    population: Text
    sample_size: Annotated[int, Field(gt=0, le=1_000_000_000)]
    source_ids: Refs
    bins: Annotated[list[ResearchBin], Field(min_length=1, max_length=60)]


class ResearchErrorSummary(Contract):
    evaluation_id: Identifier
    model_id: Identifier
    category: Text
    summary: Text
    count: Count | None = None
    source_ids: Refs


def unique(values: list[str]) -> None:
    if len(values) != len(set(values)):
        raise ValueError("Duplicate identifiers or labels.")


class ResearchArtifact(Contract):
    schema_version: Literal["1.0"]
    artifact_version: Identifier
    project_id: Literal["viguard", "lab03"]
    release: ResearchRelease
    summary: Text
    protocol: Text
    source_ids: Refs
    citations: Annotated[list[ResearchCitation], Field(min_length=1, max_length=60)]
    sections: Annotated[list[ResearchSection], Field(max_length=16)] = []
    datasets: Annotated[list[ResearchDataset], Field(max_length=12)] = []
    models: Annotated[list[ResearchModel], Field(max_length=20)] = []
    distributions: Annotated[list[ResearchDistribution], Field(max_length=20)] = []
    evaluations: Annotated[list[ResearchEvaluation], Field(max_length=20)] = []
    error_analysis: Annotated[list[ResearchErrorSummary], Field(max_length=40)] = []

    @model_validator(mode="after")
    def integrity(self):
        citations = {item.id for item in self.citations}
        datasets = {item.id: item for item in self.datasets}
        models = {item.id: item for item in self.models}
        evaluations = {item.id: item for item in self.evaluations}
        for collection in (
            self.citations,
            self.datasets,
            self.models,
            self.distributions,
            self.evaluations,
        ):
            unique([item.id for item in collection])
        unique([f"{item.origin}:{item.key}" for item in self.sections])
        for item in [
            self,
            *self.sections,
            *self.datasets,
            *self.models,
            *self.distributions,
            *self.evaluations,
            *self.error_analysis,
        ]:
            if not set(item.source_ids) <= citations:
                raise ValueError("Unresolved source reference.")
        for model in self.models:
            unique(model.labels)
        for dataset in self.datasets:
            if (
                dataset.size is not None
                and dataset.duplicates is not None
                and dataset.duplicates > dataset.size
            ):
                raise ValueError("Duplicates exceed dataset size.")
        for distribution in self.distributions:
            if distribution.dataset_id not in datasets:
                raise ValueError("Unresolved dataset reference.")
            size = datasets[distribution.dataset_id].size
            if size is not None and distribution.sample_size > size:
                raise ValueError("Distribution population exceeds dataset size.")
            unique([item.label for item in distribution.bins])
            if sum(item.count for item in distribution.bins) != distribution.sample_size:
                raise ValueError("Distribution total does not match its declared population.")
        for evaluation in self.evaluations:
            if evaluation.dataset_id not in datasets:
                raise ValueError("Unresolved evaluation dataset.")
            if evaluation.origin == "paper" and datasets[evaluation.dataset_id].origin != "paper":
                raise ValueError("Original paper results require an original paper dataset.")
            size = datasets[evaluation.dataset_id].size
            if size is not None and evaluation.sample_size > size:
                raise ValueError("Evaluation exceeds dataset size.")
            unique([item.id for item in evaluation.metrics])
            unique([item.model_id for item in evaluation.results])
            definitions = {item.id: item for item in evaluation.metrics}
            for row in evaluation.results:
                if row.model_id not in models or models[row.model_id].origin != evaluation.origin:
                    raise ValueError("Model identity/origin mismatch.")
                unique([score.metric_id for score in row.scores])
                for score in row.scores:
                    if score.metric_id not in definitions:
                        raise ValueError("Unresolved metric definition.")
                    metric = definitions[score.metric_id]
                    if (
                        (metric.unit == "fraction" and score.value > 1)
                        or (metric.unit == "percent" and score.value > 100)
                        or (metric.unit == "count" and not score.value.is_integer())
                        or (
                            metric.class_label is not None
                            and metric.class_label not in models[row.model_id].labels
                        )
                    ):
                        raise ValueError("Invalid metric value or class context.")
                matrix = row.confusion_matrix
                if matrix is not None:
                    unique(matrix.labels)
                    if (
                        set(matrix.labels) != set(models[row.model_id].labels)
                        or len(matrix.counts) != len(matrix.labels)
                        or any(len(row) != len(matrix.labels) for row in matrix.counts)
                        or sum(sum(row) for row in matrix.counts) != evaluation.sample_size
                    ):
                        raise ValueError("Invalid confusion matrix dimensions, labels or total.")
        for error in self.error_analysis:
            evaluation = evaluations.get(error.evaluation_id)
            if (
                evaluation is None
                or error.model_id not in {row.model_id for row in evaluation.results}
                or (error.count is not None and error.count > evaluation.sample_size)
            ):
                raise ValueError("Invalid error analysis reference or count.")
        return self


class ResearchReport(Contract):
    project_id: Literal["viguard", "lab03"]
    status: Literal["available", "not_ready"]
    artifact: ResearchArtifact | None
