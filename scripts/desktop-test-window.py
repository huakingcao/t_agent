import tkinter as tk
from pathlib import Path
root = tk.Tk()
root.title('Tars Remote Desktop Verification')
root.geometry('680x460+100+120')
tk.Label(root, text='Tars Agent · isolated desktop verification', font=('Sans', 18)).pack(pady=12)
text = tk.Text(root, font=('Sans', 18))
text.pack(fill='both', expand=True, padx=20, pady=12)
output = Path(__file__).resolve().parent.parent / '.state' / 'desktop-test-text.txt'
def record(event=None):
    output.write_text(text.get('1.0', 'end-1c'))
text.bind('<KeyRelease>', record)
text.focus_set()
root.mainloop()
