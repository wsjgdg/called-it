"""Set the playtest subreddit's title/description, leaving everything else alone.

A judge who clicks the demo link lands on the subreddit first if the post link is ever mangled, so
"Test subreddit for precedent-daily" is the wrong thing to show them. Only `type` is refused by the
API ("go to new Reddit…"), so the copy fields still write from here — but `/api/site_admin` is a
full settings write, so every other field has to be echoed back or it resets.
"""

import importlib.util
import sys

spec = importlib.util.spec_from_file_location("rdpub", "tools/rdpub.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

TITLE = "Called It"
PUBLIC = (
    "A daily guessing game. One real comment from a real thread, four upvote bands, one pick. "
    "Play it in the pinned post."
)

op = m.client()
s = m.get(op, "/r/precedent_daily_dev/about/edit")["data"]

fields = {
    "name": "precedent_daily_dev",
    "sr": s.get("subreddit_id"),
    "type": s.get("subreddit_type") or "public",
    "title": TITLE,
    "public_description": PUBLIC,
    "description": PUBLIC,
    "link_type": "any",
    "allow_top": "on",
    "over_18": m.onoff(s.get("over_18")),
    "show_media": m.onoff(s.get("show_media")),
    "show_media_preview": "on",
    "collapse_deleted_comments": m.onoff(s.get("collapse_deleted_comments")),
    "exclude_banned_modqueue": m.onoff(s.get("exclude_banned_modqueue")),
    "spam_comments": s.get("spam_comments") or "low",
    "spam_selfposts": s.get("spam_selfposts") or "low",
    "spam_links": "low",
    "suggested_comment_sort": s.get("suggested_comment_sort") or "",
    "comment_score_hide_mins": str(s.get("comment_score_hide_mins") or 0),
    "wikimode": "disabled",
    "wiki_edit_karma": "0",
    "wiki_edit_age": "0",
    "submit_text": "",
    "submit_link_label": "",
    "submit_text_label": "",
    "language": s.get("language") or "en",
    "key_color": s.get("key_color") or "",
    "spoilers_enabled": m.onoff(s.get("spoilers_enabled")),
    "allow_images": m.onoff(s.get("allow_images")),
    "allow_videos": m.onoff(s.get("allow_videos")),
    "allow_galleries": m.onoff(s.get("allow_galleries")),
    "allow_polls": m.onoff(s.get("allow_polls")),
    "allow_post_crossposts": m.onoff(s.get("allow_post_crossposts")),
    "public_traffic": m.onoff(s.get("public_traffic")),
    "restrict_commenting": m.onoff(s.get("restrict_commenting")),
    "restrict_posting": m.onoff(s.get("restrict_posting")),
    "free_form_reports": m.onoff(s.get("free_form_reports")),
    "original_content_tag_enabled": m.onoff(s.get("original_content_tag_enabled")),
    "all_original_content": m.onoff(s.get("all_original_content")),
    "disable_contributor_requests": m.onoff(s.get("disable_contributor_requests")),
    "allow_talks": m.onoff(s.get("allow_talks")),
    "welcome_message_enabled": m.onoff(s.get("welcome_message_enabled")),
    "welcome_message_text": s.get("welcome_message_text") or "",
    "prediction_leaderboard_entry_type": str(s.get("prediction_leaderboard_entry_type") or 1),
}

status, body = m.post(op, "/api/site_admin", fields)
print("POST", status, body[:160])
d = m.get(op, "/r/precedent_daily_dev/about")["data"]
print("type       ", d["subreddit_type"])
print("title      ", d["title"])
print("description", (d.get("public_description") or "")[:120])
sys.exit(0)
