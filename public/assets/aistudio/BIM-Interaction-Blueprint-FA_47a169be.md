# نقشهٔ مقایسه‌ای رفتار دکمه‌ها | Revit 2027 و Archicad 30

این برگه برای طراحی یک ابزار BIM مستقل است؛ اسم‌ها و مسیرهای انگلیسی برای پیدا کردن فرمان در نرم‌افزار مرجع آمده‌اند، نه برای کپی ظاهر برنامه. فهرست‌های همراه، فرمان‌ها و کنترل‌های منتخب و اثر آن‌ها را مستند می‌کنند. «پوشش گسترده» با «ممیزی همهٔ وضعیت‌های یک نصب واقعی» یکی نیست.

## ساختار سلسله‌مراتبی

| لایه | Revit | Archicad | نکته برای ابزار جدید |
|---|---|---|---|
| سند | پروژه، Family، Template؛ مدل محلی یا مشارکتی | پروژه، Template، Teamwork؛ محیط پلان، سه‌بعدی و مستندات | Command Registry یکسان؛ قابلیت‌ها تابع نوع سند و نقش |
| ابزار اصلی | Ribbon → Tab → Panel → Button/Dropdown | Menu Bar؛ Toolbox → Group → Tool؛ Toolbar | یک فرمان می‌تواند چند نقطهٔ ورود داشته باشد |
| تنظیم سریع | Properties و کنترل‌های Ribbon، Type Selector | Info Box، Favorites و Tracker | تغییر پیش‌فرض ابزار را از ویرایش انتخاب جاری جدا کن |
| انتخاب | Contextual Ribbon و راست‌کلیک | Pet Palette بسته به لبه، نقطه یا سطح؛ راست‌کلیک | حالت انتخاب و محل کلیک باید در دسترس‌بودن فرمان اثر بگذارد |
| ناوبری | Project Browser و View Tabs | Navigator: Project Map، View Map، Layout Book، Publisher Sets | مدل، نمای ذخیره‌شده، صفحهٔ انتشار و نوبت انتشار چهار چیز متفاوت‌اند |
| نوع/مصالح | Family/Type و Instance؛ Materials | ابزار و ساختار عنصر؛ Favorites، Composite، Profile و Building Material | سطح اثر تغییر را پیش از Apply به کاربر نشان بده |
| تبادل | Link یا Import؛ IFC Export Setup | Open/Merge/Hotlink؛ IFC Translators | مرجع خارجیِ به‌روزشونده، کپی داخل سند و فایل خروجی یکی نیستند |
| همکاری | Worksharing/Worksets/Synchronize | Teamwork/Reserve/Send & Receive | وضعیت مالکیت، تغییرات محلی، و انتشار را جدا نمایش بده |

منابع: [Ribbon رویت](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-GetStarted/files/GUID-1CA04013-04CE-4F55-9B0C-68FD7E7FF80B.htm) · [راهنمای Archicad 30](https://help.graphisoft.com/AC/30/INT/) · [تنظیم Toolbox](https://help.graphisoft.com/AC/30/INT/Topics/020_Configuration/020_Configuration-21.html)

## سه گردش نمونه، قدم‌به‌قدم

### ۱. دیوار مستقیم

**Revit:** `Architecture → Build → Wall: Architectural` حالت درج را فعال می‌کند. Type Selector نوع را می‌گیرد؛ Base/Top و Offsets محدودیت ارتفاع‌اند؛ Location Line تعیین می‌کند ضخامت نسبت به مسیر رسم در کدام سمت قرار بگیرد؛ Chain ادامهٔ زنجیره را کنترل می‌کند. Line ابتدا نقطهٔ شروع و بعد انتها را می‌گیرد. پس از درج، انتخاب دیوار فرمان‌های زمینه‌ای مثل Attach Top/Base را نشان می‌دهد. Attach وابستگی واقعی با عنصر هدف می‌سازد؛ شبیه Move دستی نیست.

**Archicad:** `Toolbox → Wall` سپس `Info Box → Straight Wall`. در Wall Settings، Home Story، Top Link/Height، ساختار و Reference Line را تنظیم کن. پلان ابتدا نقطهٔ اول، بعد نقطهٔ دوم را می‌گیرد. با Chained Wall، پس از آغاز ترسیم Pet Palette نوع قطعهٔ بعدی را تعیین می‌کند. پس از انتخاب دیوار، گزینه‌های Pet Palette بسته به محل کلیک ممکن است متفاوت باشند.

**معیار پذیرش:** برای دیوار ۴ متری، تغییر سمت Reference Line محل بدنه را تغییر می‌دهد، نه دو نقطه‌ای که کاربر به‌عنوان مسیر وارد کرده است. تغییر نوع/ساختار و تغییر یک نمونه باید در گزارشی که کاربر می‌بیند قابل تفکیک باشند.

[دیوار Revit](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-ArchDesign/files/GUID-550F4B3E-7D49-4A4F-BEC7-4077D5B9FC85.htm) · [تنظیم دیوار Archicad](https://help.graphisoft.com/AC/30/INT/Topics/150_UserInterfaceToolSettings/150_UserInterfaceToolSettings-3.html) · [زنجیرهٔ دیوار Archicad](https://help.graphisoft.com/AC/30/INT/Topics/040_ElementsVB/040_ElementsVB-10.html)

### ۲. کف مدل و مرز ترسیم

**Revit:** `Architecture → Build → Floor: Architectural` وارد Sketch می‌شود. Draw مسیر دستی می‌گیرد؛ Pick Walls مرز را از دیوارهای انتخاب‌شده می‌گیرد؛ گزینهٔ هسته/Offset جای آن را تغییر می‌دهد. Finish روی مرز معتبر کف می‌سازد؛ Cancel پیش‌نویس را کنار می‌گذارد.

**Archicad:** `Toolbox → Slab`؛ Slab Settings ساختار، Story، تراز و ضخامت را بسته به نوع تنظیم می‌کند. Info Box روش هندسی را تعیین می‌کند؛ با تکمیل چندضلعی یا مستطیل، دال درج می‌شود. دکمهٔ نهایی‌سازی Sketch رویت را به‌زور به مدل تعامل آرشیکد نسبت نده.

**معیار پذیرش:** مرز ناقص/خودمتقاطع دادهٔ مدل ایجاد نکند. یک بازشوی معتبر اثر مشخص روی مقادیر ناخالص و خالص داشته باشد. Cancel در هر مرحله نباید کف نیمه‌کاره جا بگذارد.

[ساخت کف در Revit](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-ArchDesign/files/GUID-A688CED0-E08C-4ED3-A8E8-14CBE78902BB.htm) · [راهنمای Archicad 30](https://help.graphisoft.com/AC/30/INT/)

### ۳. IFC و کنترل متره

**Revit:** `File → Export → IFC` پیکربندی نسخه/محدوده/نگاشت را می‌گیرد و خروجی می‌نویسد. تغییر Setup به‌معنی تغییر هندسهٔ مدل نیست. **Archicad:** در گردش خروجی IFC، Translator و محدودهٔ انتخاب داده تعیین می‌کنند چه چیزی و با چه نگاشتی صادر شود. بازکردن IFC، Merge و Hotlink را به‌صورت فرمان‌های جدا ثبت کن.

**معیار پذیرش برای ابزار جدید:** پس از ورود IFC4، GUID و منبع مقدار (Qto اصلی یا مقدار مشتق از هندسه) کنار عدد دیده شود. برای یک دیوار نمونه، منحنی/ابعاد و مساحت ناخالص/خالص با مرجع تطبیق داده شود. خطای پردازش یا مدل نمایشی نباید به‌شکل مترهٔ موفق وارد برآورد یا فاکتور شود. نسخهٔ قدیم و جدید، تغییر هندسی، تغییر مقدار و تغییر طبقه را جدا نگه دار.

[تنظیمات IFC رویت](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-DocumentPresent/files/GUID-E029E3AD-1639-4446-A935-C9796BC34C95.htm) · [خروجی IFC آرشیکد](https://help.graphisoft.com/AC/30/INT/Topics/121_IFC/121_IFC-4.html)

## قالب دقیق ثبت هر فرمان

هر ردیف یک فرمان یا کنترل معنادار است، نه کل یک صفحه یا ماژول:

| فیلد | مثال مستقل برای ابزار جدید |
|---|---|
| شناسه و مسیرها | `model.wall.draw.straight`؛ Toolbox، Command Search و میانبر |
| شرط نمایش/فعال‌بودن | مدل باز، کاربر مجاز به ویرایش، نمای قابل ترسیم |
| کلیک اول | ورود به حالت ترسیم؛ هنوز هیچ دیواری ذخیره نشده |
| کنترل‌های وابسته و پیش‌فرض | Structural/Non-structural، Type، Story، Reference، Offset، Chain؛ مقادیر پیش‌فرض از ابزار فعال |
| تعامل روی مدل | نقطهٔ اول → پیش‌نمایش → نقطهٔ دوم؛ تغییر زاویه/طول با ورودی عددی |
| Commit / Cancel | ثبت اتمیک عنصر با ID؛ Escape پیش‌نمایش ثبت‌نشده را حذف کند |
| اثرها | مدل، نمایش، متره، Undo، میزبان‌ها، لاگ؛ روشن کن کدام تغییر می‌کنند |
| خطا | طول صفر، سطح قفل‌شده، نوع حذف‌شده، یا ویرایش همزمان؛ پیام و راه بازیابی مشخص |
| پوشش | منبع رسمی یا اسکرین‌ریکورد، نسخه، وضعیت «مستند»، «آزمون‌شده در برنامه» یا «نیازمند مشاهده» |

## گرفتن فهرست واقعی نصب

1. **Revit:** `View → Windows → User Interface → Keyboard Shortcuts → All → Export`. XML خروجی را برای Command ID، Paths و Shortcuts مبنا قرار بده. [راهنمای نسخهٔ 2027](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-Customize/files/GUID-39D549F2-75EE-4C06-8B6A-3DADE1FBEF59.htm)
2. **Archicad:** `Options → Work Environment → Menus` را برای دستورهای قابل‌نمایش و ساختار منو و `Toolbars` و `Toolbox` را برای دسته‌بندی کنترل‌ها باز کن. در Keyboard Shortcuts از نمای همهٔ فرمان‌ها استفاده کن؛ **Show Shortcut List in Browser فقط میانبرهای تخصیص‌یافته را نشان می‌دهد** و جای فهرست کامل دستورها را نمی‌گیرد. [Menus](https://help.graphisoft.com/AC/30/INT/Topics/140_UserInterfaceDialogBoxes/140_UserInterfaceDialogBoxes-23.html) · [Shortcuts](https://help.graphisoft.com/AC/30/INT/Topics/140_UserInterfaceDialogBoxes/140_UserInterfaceDialogBoxes-18.html)
3. **در هر دو:** هر فرمان را با نمونهٔ تست مناسب باز کن: پلان، مقطع، 3D، شیت، جدول، سند خالی، انتخاب تکی/چندگانه، ترسیم فعال، عضو قفل یا مرجع خارجی، کاربر بدون حق ویرایش. نمودار وضعیت را تا تأیید، لغو، خطا و Undo ثبت کن. فرمانی که فقط اسمش را در XML/منو پیدا کرده‌ای «رفتارش تأیید شده» نیست.
4. **برای جلوگیری از شمردن تکراری:** «یک فرمان با چند مسیر» را با «یک دکمه که چند رفتار زمینه‌ای دارد» جدا نگه دار. کلیک روی خود ابزار از کلیک روی فلش Split Button جداست. UI پرچم غیرفعال را با دلیل بگذارد، نه اینکه نتیجه‌ای را بی‌صدا تغییر دهد.

برای بازنویسی بخش BIM یک ابزار مثل Jointwork، شروع پیشنهادی: Model/Views و نسخه‌بندی IFC → انتخاب و خواص → مقایسه و مترهٔ قابل‌ردیابی → تأیید تغییر و پیوند به هزینه. Family Editor، طراحی تأسیسات و رندر کامل دامنه‌هایی مستقل‌اند و لازم نیست شرط انتشار هستهٔ اول باشند.
