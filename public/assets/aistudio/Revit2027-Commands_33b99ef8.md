# Revit 2027 | نقشهٔ فرمان‌ها و رفتار کلیک

مبنا: نسخهٔ کامل Revit 2027، رابط انگلیسی و پروژهٔ پیش‌فرض. این سند یک نمونهٔ وسیع از فرمان‌هاست، نه صورت‌برداری تمام کنترل‌های یک نصب واقعی. مسیرهای دارای «≈» نام حوزه یا مسیر رایج‌اند و جای دقیق پنل یا نمایش آن‌ها باید در نصب مقصد بررسی شود. منبع سطرها راهنمای Autodesk است؛ اجرای دکمه‌ها در دسکتاپ در این بررسی انجام نشده است.

## ساختار رابط

File/Home ← مدیریت فایل؛ Ribbon ← تب → پنل → فرمان/منوی بازشو؛ Properties ← پارامترهای نمونه و Type Selector؛ Project Browser ← نماها، شیت‌ها، جدول‌ها، Familyها و لینک‌ها؛ Canvas ← انتخاب و ترسیم؛ View Control Bar ← تنظیم نمایش همان نما؛ ViewCube/Navigation ← جابه‌جایی دوربین. پس از انتخاب عنصر یا ورود به Sketch، تب زمینه‌ای عوض می‌شود. Family Editor و پروژه محیط‌های متفاوت‌اند. کنترل‌های Options Bar قدیمی را در 2027 از روی موقعیت نسخهٔ قبلی حدس نزنید؛ Autodesk انتقال آن‌ها به Ribbon/Properties را گزارش کرده است.

[رابط و Ribbon](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-GetStarted/files/GUID-1CA04013-04CE-4F55-9B0C-68FD7E7FF80B.htm) · [Project Browser](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-GetStarted/files/GUID-C8D3E5A6-02A5-43A9-AFFC-D49DD27398B1.htm) · [تغییر رابط در 2027](https://help.autodesk.com/view/rvt/2027/enu/?guid=GUID-C81929D7-02CB-4BF7-A637-9B98EC9EB38B)

## فایل و محیط

| مسیر / کنترل | با کلیک چه می‌شود؟ |
|---|---|
| File → New → Project | پنجرهٔ انتخاب Template باز می‌شود؛ تأیید، سند پروژهٔ جدید می‌سازد. |
| File → New → Family | انتخاب قالب Family؛ Family Editor جدا باز می‌شود. |
| File → Open | انتخاب فایل یا مدل؛ باز شدن سند، نه درج در مدل جاری. |
| File → Save As → Project | انتخاب مسیر و نام؛ ذخیرهٔ نسخهٔ جدید و ادامه روی سند مقصد. |
| File → Print | انتخاب چاپگر، محدودهٔ نماها/شیت‌ها و تنظیم برگه؛ خروجی چاپ. |
| File → Export → PDF | انتخاب مجموعهٔ نما/شیت و تنظیم نام و کیفیت؛ نوشتن PDF پس از تأیید. |
| File → Options | پنجرهٔ تنظیمات برنامه؛ اثر تنظیم با Apply/OK و بعضاً بعد از بازگشایی. |
| Quick Access → Undo | بازگرداندن آخرین تغییر قابل‌واگردانی؛ تا امکان Undo باشد. |
| Quick Access → Redo | برگرداندن تغییر Undoشده؛ پس از تغییر جدید ممکن است در دسترس نباشد. |
| View → Windows → User Interface → Project Browser | بسته یا بازکردن درخت پروژه؛ مدل تغییر نمی‌کند. |
| Properties → Type Selector | انتخاب Type برای ابزار جاری یا عنصر منتخب؛ در حالت انتخاب، نوع همان نمونه عوض می‌شود. |
| Properties → Edit Type | پنجرهٔ پارامترهای Type؛ ذخیرهٔ مقدار روی نوع مشترک همهٔ نمونه‌های آن نوع را تحت تأثیر می‌گذارد. |
| Edit Type → Duplicate | نام نوع جدید را می‌پرسد؛ نوع جدا برای تغییر بدون دست‌بردن به Type مرجع. |
| Project Browser → دابل‌کلیک View/Sheet | مدخل موجود را باز می‌کند؛ نما یا شیت جدید نمی‌سازد. |
| Project Browser → راست‌کلیک View → Duplicate View | حالت معمولی، همراه جزئیات یا وابسته؛ بسته به انتخاب، نوع رابطه با نمای مبنا فرق دارد. |

[مستندسازی و چاپ/خروجی](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-DocumentPresent/files/GUID-75DFA31F-1733-48C9-9856-1F323C0AE0E4.htm) · [نماها](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-DocumentPresent/files/GUID-FD0DBD59-43A4-4A3F-B892-43F0C766F3EA.htm)

## معماری و ترسیم

| مسیر / کنترل | با کلیک چه می‌شود؟ |
|---|---|
| Architecture → Build → Wall → Wall: Architectural | حالت ترسیم؛ Type، تراز، ارتفاع و خط مبنا را تنظیم کن؛ در حالت Line با دو نقطه یک دیوار می‌سازد. |
| Wall → Location Line | مرجع قرارگیری دیوار نسبت به مسیر رسم‌شده را تغییر می‌دهد، مثل مرکز یا وجه؛ محور هندسی و مرجع ترسیم را یکی فرض نکن. |
| Wall → Chain | پایان قطعهٔ قبلی نقطهٔ شروع قطعهٔ بعد می‌شود؛ مجموعه‌ای از قطعات دیوار ثبت می‌شود. |
| Wall → Offset | محل قرارگیری را به اندازهٔ تعیین‌شده نسبت به خط مرجع جابه‌جا می‌کند. |
| Modify Walls → Attach Top/Base | پس از انتخاب سطح هدفِ سازگار، بالا یا پایین دیوار به مرز آن وابسته می‌شود. |
| Modify Walls → Detach Top/Base | وابستگی اتصال را باز می‌کند؛ ضوابط تراز و ارتفاع را دوباره بررسی کن. |
| Modify Walls → Edit Profile | برای دیوار قابل‌ویرایش، محیط Sketch باز می‌شود؛ با Finish پروفیل اعمال و با Cancel کنار گذاشته می‌شود. |
| Architecture → Build → Door | حالت درج؛ Type در و میزبان معتبر را انتخاب کن؛ نمونهٔ در روی میزبان قرار می‌گیرد. |
| Architecture → Build → Window | مشابه درج در، با نوع پنجره و میزبان سازگار. |
| Architecture → Build → Component → Place a Component | Type Selector/Load Family برای انتخاب؛ کلیک روی نقطه، میزبان یا سطح مطابق نوع Family. |
| Architecture → Build → Floor → Floor: Architectural | وارد Sketch مرز کف می‌شود؛ خطوط رسم یا دیوارها انتخاب می‌شوند؛ Finish پس از مرز معتبر کف می‌سازد. |
| Floor Sketch → Pick Walls | لبهٔ مرز را نسبت به دیوار انتخابی، با offset و گزینهٔ هسته در صورت فعال بودن، می‌سازد. |
| Floor Sketch → Finish / Cancel | Finish مرز را اعتبارسنجی و کف را ایجاد می‌کند؛ Cancel تغییر پیش‌نویس را کنار می‌گذارد. |
| Architecture → Build → Roof → Roof by Footprint | در نمای مناسب وارد Sketch پیرامون سقف می‌شود؛ وضعیت شیب لبه‌ها قبل از Finish تعیین می‌شود. |
| Architecture → Build → Roof → Roof by Extrusion | صفحهٔ کار/تراز را تعیین کن، مقطع را بکش و عمق اکستروژن را تعیین کن؛ Finish سقف را می‌سازد. |
| Architecture → Build → Ceiling | حالت خودکارِ ناحیهٔ بسته یا Sketch دستی؛ تیپ و تراز/offset تعیین‌کننده‌اند. |
| Architecture → Circulation → Stair | ویرایش ترکیبی رمپ‌پله، پاگرد و تکیه‌گاه؛ پیش از نهایی‌سازی ارتفاع و شمار رایزر را بررسی می‌کند. |
| Architecture → Circulation → Railing | طراحی مسیر یا قرار دادن روی میزبان سازگار؛ پس از تأیید نوع/مسیر نرده ایجاد می‌شود. |
| Architecture → Room & Area → Room | درج Room در محدودهٔ قابل محاسبه؛ هندسهٔ دیوار جدید ایجاد نمی‌کند. |
| Architecture → Room & Area → Room Separator | ترسیم مرز محاسباتی اتاق؛ دیوار سه‌بعدی نیست. |
| Architecture → Room & Area → Area Plan | انتخاب Area Scheme و تراز؛ نمای مخصوص محاسبهٔ مساحت می‌سازد. |
| Architecture → Datum → Level | در نماهای مجاز خط تراز ترسیم می‌کند؛ ساخت نمای پلان به گزینه‌های ابزار وابسته است. |
| Architecture → Datum → Grid | درج محور مرجع؛ می‌توان شبکهٔ محوری را در نماهای مرتبط دید. |

[دیوار](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-ArchDesign/files/GUID-550F4B3E-7D49-4A4F-BEC7-4077D5B9FC85.htm) · [اتصال دیوار](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-ArchDesign/files/GUID-ED60CE62-B955-45E9-9D7D-00F1552D858C.htm) · [کف](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-ArchDesign/files/GUID-A688CED0-E08C-4ED3-A8E8-14CBE78902BB.htm) · [Component](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-ArchDesign/files/GUID-4261BD89-8B92-44F3-98A4-1792CE11A12E.htm)

## ویرایش و حالت زمینه‌ای

| مسیر / کنترل | با کلیک چه می‌شود؟ |
|---|---|
| Modify → Move | انتخاب عنصر و نقاط مبدأ/مقصد؛ موقعیت عوض می‌شود؛ قیود ممکن است مانع شوند. |
| Modify → Copy | مبدأ و مقصد می‌گیرد؛ نمونهٔ جدا ایجاد می‌کند و اصل می‌ماند. |
| Modify → Rotate | مرکز و زاویه/دو شعاع می‌گیرد؛ در حالت Copy نسخهٔ چرخیده می‌سازد. |
| Modify → Mirror – Pick Axis | مرجع موجود را محور تقارن می‌گیرد. |
| Modify → Mirror – Draw Axis | با دو نقطه محور تعریف می‌شود؛ گزینهٔ Copy حفظ یا جایگزینی اصل را تعیین می‌کند. |
| Modify → Align | اول مرجع و بعد وجه/لبهٔ هدف؛ با قفل اختیاری هم‌راستایی به قید تبدیل می‌شود. |
| Modify → Offset | فاصله و سمت نسبت به عنصر سازگار را می‌گیرد؛ بسته به تنظیم، جابه‌جایی یا کپی. |
| Modify → Array | نوع خطی یا شعاعی، تعداد و فاصله/زاویه؛ الگوی تکرار از انتخاب می‌سازد. |
| Modify → Split Element | انتخاب محل برش؛ عنصر سازگار به قطعات جدا تقسیم می‌شود. |
| Modify → Trim/Extend to Corner | انتخاب دو عنصر و سمت‌های باقی‌مانده؛ تا محل اتصال می‌بُرد یا امتداد می‌دهد. |
| Modify → Trim/Extend Single Element | ابتدا مرز، سپس عنصر؛ عنصر تا مرز کوتاه یا بلند می‌شود. |
| Modify → Trim/Extend Multiple Elements | یک مرز و چند عنصر؛ عمل را روی مجموعه انجام می‌دهد. |
| Modify → Pin / Unpin | قید حفاظتی علیه جابه‌جایی را می‌گذارد یا برمی‌دارد؛ با Lockِ یک رابطه یکسان نیست. |
| Modify → Split Face | Sketch روی وجه؛ ناحیهٔ سطحی ایجاد می‌کند، نه دو جسم جدا. |
| Modify → Paint | انتخاب متریال و وجه؛ ظاهر/متریال سطح را تغییر می‌دهد، نه لایهٔ ساختاری Type. |
| Modify → Match Type Properties | نمونهٔ مرجع، سپس اهداف سازگار؛ Type را تطبیق می‌دهد. |
| Modify → Join Geometry | دو عنصر سازگار انتخاب می‌شوند؛ مرز اتصال/برش هندسی تغییر می‌کند. |
| Modify → Cut Geometry | ترتیب انتخاب مهم است؛ عنصر برش‌دهنده بخشی از هندسهٔ هدف را حذف می‌کند. |
| Modify → Filter (انتخاب چندگانه) | پنجرهٔ دسته‌ها؛ انتخاب جاری را محدود می‌کند، عناصر مدل پاک نمی‌شوند. |
| Contextual → Create Group | نام گروه از انتخاب؛ نمونه‌های گروه را می‌توان تکرار کرد. |
| Contextual → Edit Group | محیط ویرایش گروه؛ Finish تغییر را به نوع گروه اعمال می‌کند. |

[ویرایش](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-Model/files/GUID-8A9B4506-D0F2-447C-91EC-BDD59C7607AE.htm) · [Align](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-Model/files/GUID-9C867721-1970-4ECC-90F1-3C112B9EC2E6.htm) · [Rotate](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-Model/files/GUID-9C25D11A-C4D3-4B0A-9793-45E82464840A.htm)

## سازه و تأسیسات

| مسیر / کنترل | با کلیک چه می‌شود؟ |
|---|---|
| Structure ≈ Column | حالت جانمایی ستون سازه‌ای؛ نوع و قیود بالا/پایین را می‌گیرد. |
| Structure ≈ Beam | ترسیم عضو سازه‌ای روی مسیر و تراز مناسب. |
| Structure ≈ Brace | دریافت دو مرجع/نقطه و قرار دادن مهاربند. |
| Structure ≈ Beam System | محیط تعریف مرز/جهت/چیدمان؛ اعضای تکراری را از یک سیستم تولید می‌کند. |
| Structure ≈ Isolated Foundation | درج پی منفرد، با نقطه یا مراجع سازگار. |
| Structure ≈ Wall Foundation | انتخاب دیوار سازه‌ای برای پی نواری. |
| Structure ≈ Foundation Slab | Sketch مرز دال پی و نهایی‌سازی. |
| Concrete Detailing ≈ Rebar | انتخاب میزبان سازگار، شکل/جهت/چیدمان؛ آرماتور درج می‌شود. |
| Systems ≈ Duct | انتخاب نوع، اندازه، offset و نقاط؛ کانال و اتصال‌های سازگار ایجاد می‌شوند. |
| Systems ≈ Pipe | انتخاب سیستم، قطر، offset و مسیر؛ لوله و اتصالات مطابق شرایط مسیریابی. |
| Systems ≈ Mechanical Equipment | انتخاب Family یا Type و محل درج؛ تجهیز در مدل قرار می‌گیرد. |
| Systems ≈ Air Terminal | انتخاب نوع و میزبان/محل مناسب؛ ترمینال هوا درج می‌شود. |
| Systems ≈ Cable Tray / Conduit | شروع مسیریابی، ابعاد و ارتفاع؛ مسیر حامل کابل یا لولهٔ برق ساخته می‌شود. |
| Systems ≈ Electrical Circuit | تجهیز یا کانکتور واجدشرایط را به مدار اختصاص می‌دهد؛ انتخاب تابلو مرحله‌ای جداست. |
| Analyze ≈ Space / Zone | Space محدودهٔ مهندسی را تعریف می‌کند؛ Zone چند Space را برای تحلیل گروه می‌کند. |

[مدل‌سازی سازه و MEP](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-GetStarted/files/GUID-1EE2B9D7-B621-4675-BB68-D7DE90D34C89.htm) · [تب Concrete Detailing نسخهٔ 2027](https://help.autodesk.com/view/rvt/2027/enu/?guid=GUID-C81929D7-02CB-4BF7-A637-9B98EC9EB38B)

## نما، مستندات و جدول

| مسیر / کنترل | با کلیک چه می‌شود؟ |
|---|---|
| View → Floor Plan | انتخاب Levelهای واجدشرایط؛ نماهای پلان ثبت می‌شوند. |
| View → Section | خط برش و جهت تعیین می‌شود؛ نمای مقطع در Browser ایجاد می‌شود. |
| View → Elevation | نشانگر نما درج می‌شود؛ جهت فعال تعیین‌کنندهٔ نماست. |
| View → Callout | قاب حول ناحیه؛ نمای جزئیات یا ارجاع به نمای موجود، بسته به حالت. |
| View → Default 3D View | نمای سه‌بعدی پیش‌فرض را باز یا ایجاد می‌کند. |
| View → 3D View → Camera | نقطهٔ دوربین و هدف؛ نمای دوربینی ساخته می‌شود. |
| View → Visibility/Graphics | پنجرهٔ دسته‌ها، فیلترها و overrideهای نمایش؛ دادهٔ هندسی تغییر نمی‌کند. |
| View Control Bar → Detail Level | Coarse/Medium/Fine برای همان نما؛ تنظیم مدل نیست. |
| View Control Bar → Visual Style | سبک نمایش مثل Hidden Line یا Shaded عوض می‌شود. |
| View Control Bar → Temporary Hide/Isolate | نمایش موقت انتخاب/دسته را محدود می‌کند؛ با Reset برمی‌گردد. |
| View Control Bar → Reveal Hidden Elements | نمایش تشخیصی عناصر مخفی‌شدهٔ نما؛ بازگردانی نیاز به فرمان Unhide دارد. |
| View → View Templates | مدیریت یا اعمال قالب نمایش؛ پارامترهای تحت کنترل قالب در نما ممکن است قفل باشند. |
| Annotate → Aligned Dimension | مراجع و محل خط اندازه؛ Annotation وابسته به نما ایجاد می‌شود. |
| Annotate → Text | کلیک برای جانمایی و ورود متن؛ یادداشت نما، نه پارامتر مدل. |
| Annotate → Tag by Category | برچسب منطبق با دسته روی یک عنصر؛ متن می‌تواند از پارامترهای عنصر خوانده شود. |
| Annotate → Tag All Not Tagged | پنجرهٔ انتخاب دسته/برچسب؛ برچسب‌گذاری گروهی در نمای جاری. |
| Annotate → Detail Line | رسم خط دوبعدی مخصوص نما، نه Model Line. |
| Annotate → Filled Region | ترسیم مرز بسته و Type هاشور؛ ناحیهٔ گرافیکی در نما. |
| Annotate → Revision Cloud | ترسیم کادر بازنگری و پیوند به Revision مربوطه. |
| View → Sheet | انتخاب Title Block/شماره و ساخت شیت؛ نماها جدا روی آن قرار می‌گیرند. |
| Sheet → Place View | انتخاب نمای موجود و موقعیت Viewport؛ مدل یا نمای جدید ایجاد نمی‌کند. |
| View → Schedules → Schedule/Quantities | دسته، فیلدها، فیلتر، مرتب‌سازی و قالب؛ جدول متصل به مدل تولید می‌شود. |
| View → Schedules → Material Takeoff | جدول از مصالح/مقادیر اجزای مدل؛ با Schedule نمونه‌های عناصر یکی نیست. |
| Schedule Properties → Fields / Filter / Sorting | ستون‌ها، شرط ورود ردیف‌ها، ترتیب و گروه‌بندی را تعیین می‌کند؛ اثر آن روی خروجی جدول است. |

[مستندات](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-DocumentPresent/files/GUID-75DFA31F-1733-48C9-9856-1F323C0AE0E4.htm) · [نماهای پروژه](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-DocumentPresent/files/GUID-8B1294DC-617E-48F9-AC18-A998F43384C9.htm) · [جدول‌ها](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-DocumentPresent/files/GUID-F50D6FF4-859E-43A2-A2F6-81C84A1BA0EB.htm)

## داده، Family، لینک و همکاری

| مسیر / کنترل | با کلیک چه می‌شود؟ |
|---|---|
| Insert → Load Family | انتخاب RFA؛ تعریف Family/Type به پروژه وارد می‌شود؛ به‌تنهایی نمونه جانمایی نمی‌کند. |
| Insert ≈ Load Autodesk Family | مرورگر محتوای Autodesk؛ انتخاب دسته/Family و بارگذاری نوع. |
| Contextual → Edit Family | برای Family قابل ویرایش، سند Family جدا باز می‌شود. |
| Family Editor → Family Types | پنجرهٔ نوع‌ها، پارامترها و فرمول‌ها؛ امکان تعریف و آزمودن تغییرات پارامتریک. |
| Family Editor ≈ Extrusion | Sketch شکل دوبعدی و عمق؛ حجم پارامتریک به Family اضافه می‌کند. |
| Family Editor → Load into Project | تغییر Family به پروژهٔ مقصد می‌رود؛ انتخاب بازنویسی اهمیت دارد. |
| Insert → Link Revit / Link IFC | فایل خارجی به‌صورت مرجع پیوندی اضافه می‌شود، نه عناصر بومی قابل‌ویرایش. |
| Insert → Link CAD | فایل CAD با تنظیم واحد و موقعیت به‌شکل مرجع پیوندی. |
| Insert → Import CAD | CAD داخل سند درج می‌شود؛ مانند Link خودکار به منبع متصل نمی‌ماند. |
| Manage Links | فهرست مراجع؛ Reload / Unload / Remove رفتارهای جداگانه دارند. |
| Manage → Project Units | قالب نمایش واحدها و دقت را تنظیم می‌کند؛ تغییر مقیاس هندسه محسوب نمی‌شود. |
| Manage → Materials | مرور/ویرایش مواد، ظاهر و داده‌های مرتبط؛ اثر تغییر ماده ممکن است بر چند عنصر مشترک باشد. |
| Manage → Project Parameters | اتصال پارامتر به دسته‌ها در سطح نمونه یا نوع. |
| Manage → Shared Parameters | تعریف/انتخاب پارامتر قابل‌اشتراک؛ اتصال به پروژه یا Family مرحلهٔ متمایز است. |
| Manage → Phases | تعریف فازها، فیلتر و نمایش گرافیکی بازه‌های ساخت/تخریب. |
| Manage → Design Options | ساخت مجموعه و گزینه برای طرح‌های جایگزین؛ نمایش وابسته به View است. |
| Collaborate → Worksets | مدیریت مجموعه‌های کار و وضعیت/مالکیت مرتبط در پروژهٔ Workshared. |
| Collaborate → Synchronize with Central | ارسال تغییرات و دریافت تغییرات مدل مرکزی، با تنظیمات همگام‌سازی. |
| Collaborate → Reload Latest | دریافت تغییرات جدید بدون انتشار تغییرات محلی. |
| File → Export → IFC | پنجرهٔ نام و Setup؛ انتخاب طرح IFC، محدوده و نگاشت، سپس ساخت فایل خروجی. |
| IFC Modify Setup → Category/Parameter Mapping | تنظیم کلاس و ویژگی مقصد؛ روی دادهٔ خروجی اثر دارد نه هندسهٔ منبع. |
| File → Export → CAD Formats | انتخاب نما/شیت، قالب خروجی، نگاشت لایه و واحد؛ فایل‌های CAD نوشته می‌شوند. |

[Family](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-Model/files/GUID-4E13773E-6FA4-4AA6-A506-8D04D39F4A05.htm) · [همکاری](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-Collaborate/files/GUID-D49CE758-A0F4-4B1D-9CBF-12B0B00F5AB3.htm) · [تنظیمات IFC](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-DocumentPresent/files/GUID-E029E3AD-1639-4446-A935-C9796BC34C95.htm) · [خروجی‌ها](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-DocumentPresent/files/GUID-A5E61A08-9635-44D0-93CA-75C15282119B.htm)

## کامل‌کردن رجیستری واقعی همان نصب

در Keyboard Shortcuts، Filter را روی همهٔ فرمان‌ها بگذارید و Export را بزنید. XML را با شناسهٔ فرمان نگه دارید؛ یک شناسه ممکن است چند مسیر نمایشی و میانبر داشته باشد. کنترل‌های داخل دیالوگ و ابزارهای وابسته به انتخاب، Sketch، Family Editor، پروژهٔ Workshared و افزونه باید با نمونهٔ جدا بررسی شوند. ثبت رفتار فقط نام فرمان نیست: کلیک اول، داده‌های ورودی، تأیید/لغو، خطا، اثر واقعی و امکان Undo را ثبت کنید.

[راهنمای میانبرهای Revit 2027](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-HaveYouTried/files/GUID-D216F1C0-6346-445B-9FA6-74E5FD43D9A4.htm) · [مستند Export XML](https://help.autodesk.com/cloudhelp/2027/ENU/Revit-Customize/files/GUID-0A6F242A-EBEF-4B9B-B974-23006DC2E882.htm)
