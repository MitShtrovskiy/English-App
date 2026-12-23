import asyncio, subprocess, sys, os, json, socket
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIX = os.path.join(ROOT, 'tests', 'fixtures')
SHOTS = os.path.join(ROOT, 'tests', 'shots')
os.makedirs(SHOTS, exist_ok=True)

def free_port():
    s = socket.socket(); s.bind(('', 0)); p = s.getsockname()[1]; s.close(); return p

def shot(name): return os.path.join(SHOTS, name)

async def launch(p):
    chrome = '/usr/bin/google-chrome'
    return await p.chromium.launch(executable_path=chrome) if os.path.exists(chrome) else await p.chromium.launch()
