"""Officials' accounts, from the computer that runs the app. Everyday work is on the site: Official Follow-up > Accounts.

  python scripts/manage_accounts.py add-admin      make an admin; asks for a name and a password you choose
  python scripts/manage_accounts.py list
  python scripts/manage_accounts.py reset NAME     choose a new password for an account, and unblock it (a lost admin password)
"""
from __future__ import annotations

import argparse
import getpass
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi import HTTPException  # noqa: E402
from sqlalchemy import select  # noqa: E402

from canalwatchai import auth, database, rbac  # noqa: E402

COMPUTER = {"role": "system", "name": "Command on the server", "username": None}
WORDS = {
    "bad_username": "Login name: 3 to 40 letters a-z, digits, dot, dash or underscore, starting with a letter or digit.",
    "bad_name": "Write the person's name (at least 2 letters).",
    "username_taken": "That login name is already used.",
    "password_length": f"The password must have {auth.MIN_LENGTH} to {auth.MAX_LENGTH} characters.",
    "password_easy": "That password is too easy to guess. Try three or four unrelated words.",
}


def ask_password(username: str) -> str:
    while True:
        first = getpass.getpass("Password (nothing shows while you type): ")
        try:
            auth.check_password_rules(first, username)
        except HTTPException as exc:
            print(WORDS[exc.detail])
            continue
        if getpass.getpass("The same password again: ") == first:
            return first
        print("The two passwords are different. Try again.")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("what", choices=["add-admin", "list", "reset"])
    parser.add_argument("name", nargs="?")
    args = parser.parse_args()
    if args.what == "reset" and not args.name:
        parser.error("reset needs a login name")
    database.init_db()
    try:
        if args.what == "list":
            for user in auth.listing():
                print(f"{user['username']:<20} {user['role']:<18} {'working' if user['active'] else 'blocked':<8} {user['name']}")
        elif args.what == "add-admin":
            username = auth.clean_username(input("Login name (for example rahima): "))
            name = input("Full name: ")
            user, _ = auth.add(username, name, "agency_admin", password=ask_password(username))
            rbac.record_audit(COMPUTER, action="add_account", target_type="account", target_id=user["id"],
                              detail={"username": username, "role": "agency_admin"})
            print(f"Done. Log in on the site as {username}.")
        else:
            username = args.name.strip().lower()
            with database.engine.connect() as conn:
                user = database.row_dict(conn.execute(select(database.users).where(database.users.c.username == username)).first())
            if not user:
                print("There is no account with that login name.")
                return 1
            auth.set_password(user, ask_password(username))
            auth.change(user["id"], {"active": True})
            rbac.record_audit(COMPUTER, action="reset_password", target_type="account", target_id=user["id"], detail={"username": username})
            print("Done. The account was logged out everywhere.")
    except HTTPException as exc:
        print(WORDS.get(exc.detail, exc.detail))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
