"""One action contract for catalogue, editor and execution; no output."""
from typing import Any

from app.keyboard import parse_combo
from app.models import ButtonInput


def validate_action(button: Any) -> ButtonInput:
    action = ButtonInput.model_validate(button)
    if not action.disabled:
        if action.action_type == "macro":
            for step in action.macro:
                parse_combo(step.keys)
        elif action.action_type == "hotkey":
            parse_combo(action.keys)
    return action
