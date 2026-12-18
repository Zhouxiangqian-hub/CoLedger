from .models import AuditLog


def log_audit(ctx, action: str, summary: str, target_type: str = "", target_id="", diff=None):
    ctx.db.add(AuditLog(
        family_id=ctx.family_id, actor_id=ctx.user.id, actor_name=ctx.user.name,
        action=action, target_type=target_type, target_id=str(target_id or ""),
        summary=summary[:240], diff_json=diff,
    ))
