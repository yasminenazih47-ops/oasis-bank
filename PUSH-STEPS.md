# خطوات الرفع على GitHub

1. اعملی ريبو جديد على github.com باسم `oasis-bank`، **فاضي** (بدون README ولا .gitignore)، وانسخي رابط الريبو.

```bash
cd oasis-bank
git init
git add .
git commit -m "Oasis Bank: C++ engine and Node.js web app"
git branch -M main
git remote add origin <رابط الريبو>
git push -u origin main
```

لو ظهر خطأ إن الاسم أو الإيميل غير معروف:

```bash
git config --global user.name "اسمك"
git config --global user.email "بريدك"
```

---

# How to push to GitHub

1. Create a new **empty** repo on github.com named `oasis-bank` (no README, no .gitignore) and copy its URL.

```bash
cd oasis-bank
git init
git add .
git commit -m "Oasis Bank: C++ engine and Node.js web app"
git branch -M main
git remote add origin <your repo URL>
git push -u origin main
```

If the commit complains about identity:

```bash
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
```
