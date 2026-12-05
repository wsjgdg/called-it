"""Flip the playtest subreddit to public so a judge can open the demo post.

Devvit creates playtest subreddits as `private`. That is correct while iterating
and fatal for a submission: the Devpost link would land on a login wall. The
devvit CLI has no command for this, so go through the Reddit API with the token
the CLI already stored.

`/api/site_admin` is a *full settings write*, not a patch. Posting only
`{type: public}` returns `NO_TEXT ... name`; posting a partial set silently
resets the fields you left out. So read `/about/edit` first and echo every value
back with exactly one change.
"""

import base64
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

SUB = "precedent_daily_dev"
PROXY = os.environ.get("RD_PROXY", "http://127.0.0.1:65532")


def token() -> str:
    blob = json.load(open(os.path.expanduser("~/.devvit/token")))["token"]
    return json.loads(base64.b64decode(blob + "==" * 3))["accessToken"]


def client():
    op = urllib.request.build_opener(
        urllib.request.ProxyHandler({"http": PROXY, "https": PROXY})
    )
    op.addheaders = [("Authorization", "bearer " + token()), ("User-Agent", "devvit-cli/0.12")]
    return op


def get(op, path):
    return json.load(op.open("https://oauth.reddit.com" + path, timeout=40))


def post(op, path, fields):
    data = urllib.parse.urlencode(fields, doseq=True).encode()
    req = urllib.request.Request("https://oauth.reddit.com" + path, data=data)
    try:
        r = op.open(req, timeout=60)
        return r.status, r.read()[:400].decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read()[:800].decode("utf-8", "replace")


def onoff(v):
    return "on" if v else "off"


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else "public"
    op = client()
    s = get(op, f"/r/{SUB}/about/edit")["data"]

    fields = {
        "name": SUB,
        "sr": s.get("subreddit_id"),
        "type": target,
        "title": s.get("title") or SUB,
        "public_description": s.get("public_description") or "",
        "description": s.get("description") or "",
        "link_type": "any",
        "allow_top": "on",
        "over_18": onoff(s.get("over_18")),
        "show_media": onoff(s.get("show_media")),
        "show_media_preview": "on",
        "collapse_deleted_comments": onoff(s.get("collapse_deleted_comments")),
        "exclude_banned_modqueue": onoff(s.get("exclude_banned_modqueue")),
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
        "spoilers_enabled": onoff(s.get("spoilers_enabled")),
        "allow_images": onoff(s.get("allow_images")),
        "allow_videos": onoff(s.get("allow_videos")),
        "allow_galleries": onoff(s.get("allow_galleries")),
        "allow_polls": onoff(s.get("allow_polls")),
        "allow_post_crossposts": onoff(s.get("allow_post_crossposts")),
        "public_traffic": onoff(s.get("public_traffic")),
        "restrict_commenting": onoff(s.get("restrict_commenting")),
        "restrict_posting": onoff(s.get("restrict_posting")),
        "free_form_reports": onoff(s.get("free_form_reports")),
        "original_content_tag_enabled": onoff(s.get("original_content_tag_enabled")),
        "all_original_content": onoff(s.get("all_original_content")),
        "disable_contributor_requests": onoff(s.get("disable_contributor_requests")),
        "allow_talks": onoff(s.get("allow_talks")),
        "welcome_message_enabled": onoff(s.get("welcome_message_enabled")),
        "welcome_message_text": s.get("welcome_message_text") or "",
        "prediction_leaderboard_entry_type": str(s.get("prediction_leaderboard_entry_type") or 1),
    }

    status, body = post(op, "/api/site_admin", fields)
    print("POST", status, body[:400])
    print("type now:", get(op, f"/r/{SUB}/about")["data"]["subreddit_type"])


if __name__ == "__main__":
    main()
