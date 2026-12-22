"""Flowchart rules from PRD section 4.4. The Swift version must behave the same way.

A chart is {"title", "nodes": [{"id", "label", "shape"}], "edges": [{"from", "to", "label"}]}.
"""

import copy

from contracts import SHAPES

MAX_NODES = 12


class InvalidEdit(Exception):
    pass


def chart_problem(chart):
    """Return why a chart is invalid, or None if it is fine."""
    ids = [node["id"] for node in chart["nodes"]]
    if not 1 <= len(ids) <= MAX_NODES:
        return f"chart has {len(ids)} boxes, allowed 1 to {MAX_NODES}"
    if len(set(ids)) != len(ids):
        return "two boxes share an ID"
    if any(not node["label"].strip() for node in chart["nodes"]):
        return "a box has an empty label"
    if any(node["shape"] not in SHAPES for node in chart["nodes"]):
        return "unknown shape"
    seen = set()
    for edge in chart["edges"]:
        pair = (edge["from"], edge["to"])
        if pair[0] not in ids or pair[1] not in ids:
            return "an arrow points to a missing box"
        if pair[0] == pair[1]:
            return "an arrow goes from a box to itself"
        if pair in seen:
            return "duplicate arrow"
        seen.add(pair)
    return None


def apply_operations(chart, operations):
    """Return an edited copy. Raise InvalidEdit, leaving the original alone, if anything is wrong."""
    editor = _Editor(chart)
    for operation in operations:
        editor.apply(operation)
    problem = chart_problem(editor.chart)
    if problem:
        raise InvalidEdit(problem)
    return editor.chart


class _Editor:
    def __init__(self, chart):
        self.chart = copy.deepcopy(chart)
        self.original_ids = {node["id"] for node in chart["nodes"]}
        self.used_ids = set(self.original_ids)
        self.temporary = {}  # the model's new_id -> permanent ID

    def apply(self, operation):
        name = operation["op"]
        handler = getattr(self, "_" + name, None)
        if handler is None:
            raise InvalidEdit(f"unknown operation {name}")
        handler(operation)

    # Helpers

    def _node(self, operation, field):
        given = operation.get(field)
        wanted = self.temporary.get(given, given)
        for node in self.chart["nodes"]:
            if node["id"] == wanted:
                return node
        raise InvalidEdit(f"{operation['op']}: no box with ID {given!r}")

    def _edge(self, start, end):
        for edge in self.chart["edges"]:
            if edge["from"] == start["id"] and edge["to"] == end["id"]:
                return edge
        return None

    def _add_edge(self, start_id, end_id, label=""):
        self.chart["edges"].append({"from": start_id, "to": end_id, "label": label})

    def _label(self, operation):
        label = (operation.get("label") or "").strip()
        if not label:
            raise InvalidEdit(f"{operation['op']}: empty label")
        return label

    def _new_node(self, operation):
        label = self._label(operation)
        number = 1
        while f"n{number}" in self.used_ids:
            number += 1
        permanent = f"n{number}"
        self.used_ids.add(permanent)

        temporary = operation.get("new_id")
        if temporary:
            if temporary in self.temporary or temporary in self.original_ids:
                raise InvalidEdit(f"new_id {temporary!r} is already used")
            self.temporary[temporary] = permanent
        node = {"id": permanent, "label": label, "shape": operation.get("shape") or "box"}
        self.chart["nodes"].append(node)
        return node

    def _splice(self, edge, operation):
        """Route an arrow through a new box. Its label stays on the first half."""
        new = self._new_node(operation)
        end = edge["to"]
        edge["to"] = new["id"]
        self._add_edge(new["id"], end)

    # Operations

    def _add_node(self, operation):
        self._new_node(operation)

    def _insert_after(self, operation):
        node = self._node(operation, "node")
        outgoing = [edge for edge in self.chart["edges"] if edge["from"] == node["id"]]
        if len(outgoing) > 1:
            raise InvalidEdit("insert_after: several outgoing arrows, ask which branch")
        if outgoing:
            self._splice(outgoing[0], operation)
        else:
            self._add_edge(node["id"], self._new_node(operation)["id"])

    def _insert_between(self, operation):
        edge = self._edge(self._node(operation, "node"), self._node(operation, "to"))
        if edge is None:
            raise InvalidEdit("insert_between: no arrow between those boxes")
        self._splice(edge, operation)

    def _rename_node(self, operation):
        self._node(operation, "node")["label"] = self._label(operation)

    def _set_shape(self, operation):
        if operation.get("shape") not in SHAPES:
            raise InvalidEdit("set_shape: no shape given")
        self._node(operation, "node")["shape"] = operation["shape"]

    def _remove_node(self, operation):
        node = self._node(operation, "node")
        incoming = [edge for edge in self.chart["edges"] if edge["to"] == node["id"]]
        outgoing = [edge for edge in self.chart["edges"] if edge["from"] == node["id"]]
        self.chart["nodes"].remove(node)
        self.chart["edges"] = [
            edge for edge in self.chart["edges"] if node["id"] not in (edge["from"], edge["to"])]
        if len(incoming) == 1 and len(outgoing) == 1:
            start, end = incoming[0]["from"], outgoing[0]["to"]
            joined = any((e["from"], e["to"]) == (start, end) for e in self.chart["edges"])
            if start != end and not joined:
                self._add_edge(start, end, incoming[0]["label"] or outgoing[0]["label"])

    def _connect(self, operation):
        start, end = self._node(operation, "node"), self._node(operation, "to")
        if start is end:
            raise InvalidEdit("connect: a box cannot point to itself")
        if self._edge(start, end):
            raise InvalidEdit("connect: that arrow already exists")
        self._add_edge(start["id"], end["id"], (operation.get("label") or "").strip())

    def _disconnect(self, operation):
        edge = self._edge(self._node(operation, "node"), self._node(operation, "to"))
        if edge is None:
            raise InvalidEdit("disconnect: no arrow between those boxes")
        self.chart["edges"].remove(edge)


def signature(chart, accept=None):
    """A form of the chart that ignores IDs, order and capitals, for comparing two charts.

    `accept` maps an expected label to other wordings that are equally right.
    """
    same = {_plain(other): _plain(label)
            for label, others in (accept or {}).items() for other in others}

    def name(text):
        return same.get(_plain(text), _plain(text))

    labels = {node["id"]: name(node["label"]) for node in chart["nodes"]}
    return (
        sorted((labels[node["id"]], node["shape"]) for node in chart["nodes"]),
        sorted((labels[e["from"]], labels[e["to"]], _plain(e["label"])) for e in chart["edges"]),
    )


def describe(chart):
    labels = {node["id"]: node["label"] for node in chart["nodes"]}
    boxes = ", ".join(f"{node['label']} ({node['shape']})" for node in chart["nodes"])
    arrows = ", ".join(
        f"{labels[e['from']]} →{' [' + e['label'] + '] ' if e['label'] else ' '}{labels[e['to']]}"
        for e in chart["edges"])
    return f"boxes: {boxes}; arrows: {arrows or 'none'}"


def _plain(text):
    return " ".join(text.lower().split())
