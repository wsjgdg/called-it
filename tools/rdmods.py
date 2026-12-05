import importlib.util
import json

spec = importlib.util.spec_from_file_location("rdpub", "tools/rdpub.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

op = m.client()
me = m.get(op, "/api/v1/me")
print("user:", me.get("name"))
subs = m.get(op, "/subreddits/mine/moderator?limit=100")
for c in subs["data"]["children"]:
    d = c["data"]
    print(f'{d["display_name"]:32} {d["subreddit_type"]:10} subs={d["subscribers"]:>7} created={d["created_utc"]}')
