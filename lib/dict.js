/* =========================================================================
 * lib/dict.js — 本地静态知识库（完全离线，随插件打包，无任何网络/密钥依赖）
 *
 * 包含：
 *  - MAKES：品牌 / 车型 / 车型别名 / Trim 别名
 *  - AMBIGUOUS：本身是常用英文单词的车型名，必须同句出现品牌才采信
 *  - GENERATION_HINTS：只有在文本明确写出代际代号时才填写
 *  - PARTS：21 类汽配的中英文触发词、品牌词、动作词
 *  - LEX：车辆归属关系线索词
 *
 * 数据格式（压缩写法）："车型名|别名1,别名2~Trim1,Trim2"
 * ========================================================================= */
(function () {
  "use strict";
  const VF = (globalThis.VF = globalThis.VF || {});
  const D = (VF.dict = {});

  /* ------------------------- 品牌 / 车型 / Trim ------------------------- */
  // [规范品牌名, 品牌别名, [车型定义...]]
  const RAW = [
    ["Ford", "ford,fomoco,blue oval", [
      "F-150|f150,f 150,f-150,f series f150,f150 lightning~Lariat,XLT,XL,Platinum,King Ranch,Raptor,Raptor R,Tremor,STX,Limited,Lightning,Heritage,XLT Sport,Shelby",
      "F-250|f250,f 250,f-250,super duty f250~Lariat,XLT,XL,Platinum,Platinum Plus,King Ranch,Tremor,Limited",
      "F-350|f350,f 350,f-350,super duty f350~Lariat,XLT,XL,Platinum,King Ranch,Tremor,Limited,Dually",
      "Super Duty|super duty,superduty,f250 f350~Lariat,XLT,XL,Platinum,King Ranch,Tremor,Limited",
      "Bronco|bronco,ford bronco~Big Bend,Black Diamond,Outer Banks,Badlands,Wildtrak,Everglades,Heritage,Raptor,Sasquatch,Sasquatch Package,Base,Sport",
      "Bronco Sport|bronco sport~Big Bend,Heritage,Badlands,Outer Banks",
      "Ranger|ranger,ford ranger~XL,XLT,Lariat,Raptor,Tremor,Wildtrak,FX4",
      "Maverick|maverick,ford maverick~XL,XLT,Lariat,Tremor,Hybrid",
      "Explorer|explorer,ford explorer~Base,XLT,Limited,ST,Platinum,Timberline,King Ranch",
      "Expedition|expedition,ford expedition~XLT,Limited,Platinum,King Ranch,Timberline,MAX,Stealth",
      "Escape|escape,ford escape~S,SE,SEL,Titanium,Hybrid,PHEV,ST-Line",
      "Edge|edge,ford edge~SE,SEL,Titanium,ST,ST-Line",
      "Mustang|mustang,ford mustang~GT,EcoBoost,Mach 1,Shelby GT350,Shelby GT500,Bullitt,Dark Horse,California Special,V6",
      "Mustang Mach-E|mustang mach e,mach e,mach-e~Select,Premium,California Route 1,GT,Rally",
      "F-150 Lightning|f150 lightning,f-150 lightning~XLT,Lariat,Platinum,Pro",
      "Focus|focus,ford focus~S,SE,SEL,Titanium,ST,RS",
      "Fiesta|fiesta,ford fiesta~S,SE,Titanium,ST",
      "Fusion|fusion,ford fusion~S,SE,SEL,Titanium,Sport,Hybrid",
      "Excursion|excursion,ford excursion~XLT,Limited,Eddie Bauer",
      "Transit|transit,ford transit~150,250,350,Cargo,Passenger,Trail",
      "GT|ford gt,ford gt40,gt40",
    ]],
    ["Ram", "ram,ram trucks,stellantis ram", [
      "1500|ram 1500,1500 ram,ram1500~Tradesman,Big Horn,Lone Star,Laramie,Rebel,Limited,Longhorn,TRX,RHO,Sport,Bighorn,Laramie Longhorn",
      "2500|ram 2500,2500 ram~Tradesman,Big Horn,Laramie,Limited,Longhorn,Power Wagon,Rebel",
      "3500|ram 3500,3500 ram~Tradesman,Big Horn,Laramie,Limited,Longhorn,Dually",
      "TRX|trx,ram trx",
      "Power Wagon|power wagon,powerwagon",
      "ProMaster|promaster,ram promaster~1500,2500,3500",
      "Dakota|dakota,ram dakota",
    ]],
    ["Chevrolet", "chevrolet,chevy,cheverolet,gm chevy", [
      "Silverado 1500|silverado 1500,silverado,silverado1500,chevy silverado~WT,Custom,Custom Trail Boss,LT,LT Trail Boss,Trail Boss,RST,LTZ,High Country,Z71,Custom,Work Truck",
      "Silverado 2500HD|silverado 2500hd,2500hd silverado,silverado 2500~WT,Custom,LT,LTZ,High Country,Z71",
      "Silverado 3500HD|silverado 3500hd,3500hd silverado~WT,LT,LTZ,High Country,Dually",
      "Colorado|colorado,chevy colorado~WT,LT,Trail Boss,Z71,ZR2,Bison,Work Truck",
      "Tahoe|tahoe,chevy tahoe~LS,LT,LTZ,High Country,Z71,PPV,RST",
      "Suburban|suburban,chevy suburban~LS,LT,LTZ,High Country,Z71,RST",
      "Blazer|blazer,chevy blazer~L,LT,RS,Premier",
      "Equinox|equinox,chevy equinox~L,LS,LT,RS,Premier",
      "Traverse|traverse,chevy traverse~LS,LT,RS,Premier",
      "Trailblazer|trailblazer,chevy trailblazer~L,LS,LT,RS,ACTIV",
      "Trax|trax,chevy trax~LS,LT,RS,ACTIV",
      "Camaro|camaro,chevy camaro~1LT,2LT,1SS,2SS,ZL1,Z28,LT1,RS,V6",
      "Corvette|corvette,chevy corvette,c8,c7,c6~Stingray,Z06,ZR1,Grand Sport,E-Ray,Base,3LT,2LT",
      "Malibu|malibu,chevy malibu~L,LS,LT,RS,Premier",
      "Impala|impala,chevy impala~LS,LT,LTZ",
      "Cruze|cruze,chevy cruze~L,LS,LT,Premier",
      "Spark|spark,chevy spark~LS,LT,ACTIV",
      "Bolt EV|bolt ev,chevy bolt,bolt~LT,Premier",
      "Bolt EUV|bolt euv~LT,Premier,Launch Edition",
      "Avalanche|avalanche,chevy avalanche~LS,LT,LTZ,Z71",
      "S-10|s10,s-10,chevy s10",
      "C/K|chevy c10,c10,chevy k10,k10,c/k,chevy c/k,square body",
      "El Camino|el camino,elcamino",
      "Volt|volt,chevy volt~LT,Premier",
      "Silverado EV|silverado ev~WT,LT,RST,Trail Boss",
    ]],
    ["GMC", "gmc,gmc trucks", [
      "Sierra 1500|sierra 1500,sierra,gmc sierra,sierra1500~Pro,SLE,SLT,AT4,AT4X,Denali,Denali Ultimate,Elevation",
      "Sierra 2500HD|sierra 2500hd,2500hd sierra~Pro,SLE,SLT,AT4,Denali",
      "Sierra 3500HD|sierra 3500hd~Pro,SLE,SLT,Denali",
      "Canyon|canyon,gmc canyon~Elevation,AT4,AT4X,Denali",
      "Yukon|yukon,gmc yukon~SLE,SLT,AT4,Denali,Denali Ultimate",
      "Yukon XL|yukon xl~SLE,SLT,AT4,Denali",
      "Acadia|acadia,gmc acadia~SLE,SLT,AT4,Denali",
      "Terrain|terrain,gmc terrain~SLE,SLT,AT4,Denali",
      "Hummer EV|hummer ev,gmc hummer ev~EV2,EV3X,Edition 1,Omega",
      "Syclone|syclone,gmc syclone",
      "Typhoon|typhoon,gmc typhoon",
    ]],
    ["Dodge", "dodge,mopar", [
      "Charger|charger,dodge charger~SXT,GT,R/T,Scat Pack,Hellcat,Redeye,Daytona,Pursuit",
      "Challenger|challenger,dodge challenger~SXT,GT,R/T,Scat Pack,Hellcat,Redeye,Demon,T/A",
      "Durango|durango,dodge durango~SXT,GT,R/T,Citadel,SRT,Hellcat,Pursuit",
      "Ram 1500|dodge ram 1500,dodge ram~SLT,Laramie,TRX,Rebel,Big Horn",
      "Dakota|dodge dakota",
      "Journey|journey,dodge journey~SE,SXT,GT,Crossroad",
      "Grand Caravan|grand caravan~SE,SXT",
      "Viper|viper,dodge viper~SRT-10,GTS,ACR",
      "Magnum|magnum,dodge magnum~SE,SXT,R/T,SRT8",
      "Hornet|hornet,dodge hornet~GT,GT Plus,R/T",
      "Nitro|nitro,dodge nitro",
      "Dart|dart,dodge dart~SE,SXT,GT,Limited",
    ]],
    ["Jeep", "jeep,jeep usa", [
      "Wrangler|wrangler,jeep wrangler,jk,jku,jl,jlu,tj,yj~Sport,Sport S,Willys,Sahara,Rubicon,High Altitude,4xe,Mojave,Unlimited,Freedom,Altitude",
      "Gladiator|gladiator,jeep gladiator,jt~Sport,Sport S,Willys,Overland,Rubicon,Mojave,High Altitude,Launch Edition",
      "Grand Cherokee|grand cherokee,jeep grand cherokee,wj,wk,wk2~Laredo,Limited,Overland,Summit,Trailhawk,SRT,Trackhawk,4xe,Altitude",
      "Cherokee|cherokee,jeep cherokee,kl~Sport,Latitude,Limited,Trailhawk,Overland",
      "Compass|compass,jeep compass~Sport,Latitude,Limited,Trailhawk",
      "Renegade|renegade,jeep renegade~Sport,Latitude,Limited,Trailhawk",
      "Patriot|patriot,jeep patriot~Sport,Latitude,Limited",
      "Liberty|liberty,jeep liberty,kj~Sport,Limited,Renegade",
      "Wagoneer|wagoneer,jeep wagoneer~Series I,Series II,Series III,Base,Carbide",
      "Grand Wagoneer|grand wagoneer~Series I,Series II,Series III,Obsidian",
      "Commander|commander,jeep commander~Sport,Limited,Overland",
      "Comanche|comanche,jeep comanche,mj",
      "CJ|cj5,cj7,jeep cj",
    ]],
    ["Toyota", "toyota,toyoda", [
      "Tacoma|tacoma,toyota tacoma,taco~SR,SR5,TRD Sport,TRD Off-Road,TRD Pro,Limited,Trail Edition,PreRunner",
      "Tundra|tundra,toyota tundra~SR,SR5,Limited,Platinum,1794,1794 Edition,TRD Pro,Capstone",
      "4Runner|4runner,toyota 4runner,forerunner~SR5,TRD Sport,TRD Off-Road,TRD Pro,Limited,40th Anniversary",
      "Sequoia|sequoia,toyota sequoia~SR5,Limited,Platinum,TRD Pro,Capstone,1794",
      "Land Cruiser|land cruiser,landcruiser,lc200,lc300,lc100,lc80,fj80~Base,Heritage,First Edition,1958",
      "FJ Cruiser|fj cruiser,fjcruiser,fj",
      "Hilux|hilux,toyota hilux",
      "RAV4|rav4,toyota rav4~LE,XLE,XLE Premium,Adventure,TRD Off-Road,Limited,Hybrid",
      "Highlander|highlander,toyota highlander~LE,XLE,XSE,Limited,Platinum,Hybrid",
      "Camry|camry,toyota camry~LE,SE,XLE,XSE,TRD,Hybrid",
      "Corolla|corolla,toyota corolla~L,LE,SE,XSE,GR,Hybrid,Hatchback",
      "Supra|supra,toyota supra,gr supra,a90,a80~3.0,3.0 Premium,A91,Launch Edition",
      "GR86|gr86,toyota 86,gt86,frs,fr-s,scion fr-s~Base,Premium,TRD Special Edition",
      "Prius|prius,toyota prius~LE,XLE,Limited,Prime",
      "Sienna|sienna,toyota sienna~LE,XLE,XSE,Limited,Platinum,Woodland",
      "T100|t100,toyota t100",
      "Crown|crown,toyota crown~XLE,Limited,Platinum",
      "bZ4X|bz4x~XLE,Limited",
    ]],
    ["Nissan", "nissan,datsun", [
      "Frontier|frontier,nissan frontier~S,SV,PRO-X,PRO-4X,SL",
      "Titan|titan,nissan titan~S,SV,PRO-4X,SL,Platinum Reserve",
      "Titan XD|titan xd~S,SV,PRO-4X,SL,Platinum Reserve",
      "Armada|armada,nissan armada~S,SV,SL,Platinum,Platinum Reserve",
      "Pathfinder|pathfinder,nissan pathfinder~S,SV,SL,Platinum,Rock Creek",
      "Xterra|xterra,nissan xterra~S,SE,Off-Road,PRO-4X",
      "Rogue|rogue,nissan rogue~S,SV,SL,Platinum",
      "Altima|altima,nissan altima~S,SV,SL,SR",
      "Sentra|sentra,nissan sentra~S,SV,SR",
      "Maxima|maxima,nissan maxima~S,SV,SL,SR,Platinum",
      "Murano|murano,nissan murano~S,SV,SL,Platinum",
      "Kicks|kicks,nissan kicks~S,SV,SR",
      "370Z|370z,nissan 370z,nismo 370z~Base,Sport,Touring,Nismo",
      "350Z|350z,nissan 350z~Base,Enthusiast,Touring,Track,Nismo",
      "Z|nissan z,rz34,400z~Sport,Performance,Proto,Nismo",
      "GT-R|gt-r,gtr,nissan gtr,r35~Premium,Black Edition,Track Edition,Nismo,T-spec",
      "Hardbody|hardbody,d21,nissan d21",
      "Leaf|leaf,nissan leaf~S,SV,SL,Plus",
    ]],
    ["Honda", "honda", [
      "Ridgeline|ridgeline,honda ridgeline~RT,RTL,RTL-E,Black Edition,Sport,TrailSport",
      "Pilot|pilot,honda pilot~LX,Sport,EX-L,Touring,Elite,TrailSport",
      "Passport|passport,honda passport~Sport,EX-L,Touring,Elite,TrailSport",
      "CR-V|cr-v,crv,honda crv~LX,EX,EX-L,Sport,Touring,Hybrid",
      "HR-V|hr-v,hrv~LX,Sport,EX-L",
      "Civic|civic,honda civic~LX,Sport,EX,Touring,Si,Type R,Hatchback",
      "Accord|accord,honda accord~LX,Sport,EX,EX-L,Touring,Hybrid",
      "Odyssey|odyssey,honda odyssey~LX,EX,EX-L,Touring,Elite",
      "Element|element,honda element~DX,LX,EX,SC",
      "S2000|s2000,honda s2000~Base,CR,AP1,AP2",
      "Fit|fit,honda fit~LX,Sport,EX",
      "Prologue|prologue,honda prologue~Elite,Touring,EX",
      "Talon|talon,honda talon~1000R,1000X,1000X-4,1000X-4 Fox Live Valve",
      "Pioneer|pioneer,honda pioneer~1000,1000-5,700,520,500",
      "Rancher|rancher,honda rancher~420,4x4",
      "Foreman|foreman,honda foreman~520,Rubicon,4x4",
    ]],
    ["Subaru", "subaru,subie", [
      "Outback|outback,subaru outback~Base,Premium,Onyx,Limited,Touring,XT,Wilderness",
      "Forester|forester,subaru forester~Base,Premium,Sport,Limited,Touring,Wilderness",
      "Crosstrek|crosstrek,subaru crosstrek,xv crosstrek~Base,Premium,Sport,Limited,Wilderness,Hybrid",
      "Impreza|impreza,subaru impreza~Base,Premium,Sport,Limited,WRX",
      "WRX|wrx,subaru wrx~Base,Premium,Limited,GT,TR,STI,STi",
      "BRZ|brz,subaru brz~Premium,Limited,tS,TS",
      "Ascent|ascent,subaru ascent~Base,Premium,Onyx,Limited,Touring",
      "Baja|baja,subaru baja",
      "Legacy|legacy,subaru legacy~Base,Premium,Sport,Limited,Touring,GT",
      "Solterra|solterra,subaru solterra~Premium,Limited,Touring",
    ]],
    ["Tesla", "tesla", [
      "Model 3|model 3,model3~Standard Range,Long Range,Performance,RWD,AWD,Highland",
      "Model Y|model y,modely~Long Range,Performance,RWD,AWD,Juniper",
      "Model S|model s,models~Long Range,Plaid,75D,100D,P85D",
      "Model X|model x,modelx~Long Range,Plaid",
      "Cybertruck|cybertruck,cyber truck~RWD,AWD,Cyberbeast,Foundation Series",
      "Roadster|roadster,tesla roadster",
    ]],
    ["Rivian", "rivian", [
      "R1T|r1t,rivian r1t~Adventure,Launch Edition,Explore,Max,Dual,Quad",
      "R1S|r1s,rivian r1s~Adventure,Launch Edition,Explore,Max,Dual,Quad",
    ]],
    ["Hyundai", "hyundai", [
      "Santa Cruz|santa cruz,hyundai santa cruz~SE,SEL,Night,Limited,XRT",
      "Santa Fe|santa fe~SE,SEL,XRT,Limited,Calligraphy",
      "Tucson|tucson~SE,SEL,XRT,N Line,Limited",
      "Palisade|palisade~SE,SEL,XRT,Limited,Calligraphy",
      "Ioniq 5|ioniq 5,ioniq5~SE,SEL,Limited,N",
      "Ioniq 6|ioniq 6,ioniq6~SE,SEL,Limited",
      "Kona|kona~SE,SEL,N Line,Limited,N",
      "Elantra|elantra~SE,SEL,Limited,N,N Line",
      "Sonata|sonata~SE,SEL,Limited,N Line,N",
    ]],
    ["Kia", "kia", [
      "Telluride|telluride~LX,S,EX,SX,X-Line,X-Pro,Prestige",
      "Sorento|sorento~LX,S,EX,SX,X-Line,Prestige",
      "Sportage|sportage~LX,EX,SX,X-Line,X-Pro,Prestige",
      "EV6|ev6~Light,Wind,GT-Line,GT",
      "EV9|ev9~Light,Wind,Land,GT-Line",
      "Carnival|carnival~LX,EX,SX,Prestige",
      "Stinger|stinger~GT-Line,GT,GT2",
      "Soul|soul~LX,S,GT-Line,X-Line",
      "K5|k5~LX,LXS,GT-Line,EX,GT",
    ]],
    ["Volkswagen", "volkswagen,vw,volkswagon", [
      "Golf|golf,vw golf~S,SE,SEL,GTI,Golf R,R,TSI,TDI",
      "GTI|gti,vw gti~S,SE,Autobahn,Performance",
      "Golf R|golf r,vw golf r~Base,20th Anniversary",
      "Jetta|jetta,vw jetta~S,SE,SEL,GLI,R-Line",
      "Tiguan|tiguan~S,SE,SEL,R-Line",
      "Atlas|atlas~S,SE,SEL,Premium,Cross Sport",
      "ID.4|id.4,id4~Pro,Pro S,Pro S Plus,S",
      "ID. Buzz|id buzz,id. buzz~Pro S,First Edition",
      "Taos|taos~S,SE,SEL",
      "Passat|passat~S,SE,SEL,R-Line",
      "Beetle|beetle,vw beetle~S,SE,SEL,Convertible,R-Line",
      "Touareg|touareg~V6,V8,TDI,Hybrid",
      "Amarok|amarok,vw amarok",
    ]],
    ["Audi", "audi", [
      "A4|a4,audi a4~Premium,Premium Plus,Prestige,Quattro,S4,Allroad",
      "A6|a6,audi a6~Premium,Premium Plus,Prestige,S6,RS6",
      "Q5|q5,audi q5~Premium,Premium Plus,Prestige,SQ5",
      "Q7|q7,audi q7~Premium,Premium Plus,Prestige,SQ7",
      "Q8|q8,audi q8~Premium,Premium Plus,Prestige,SQ8,RS Q8",
      "RS6|rs6,rs6 avant~Base,Performance",
      "R8|r8,audi r8~V10,V10 Plus,V8",
      "TT|tt,audi tt,tt rs~Base,S,TTS,TT RS",
      "e-tron|e-tron,etron,q8 e-tron~Premium,Premium Plus,Prestige",
    ]],
    ["BMW", "bmw,bimmer", [
      "3 Series|3 series,330i,330,328i,335i,340i,e90,f30,g20~330i,330e,M340i,M3",
      "5 Series|5 series,530i,540i,550i,e60,f10,g30~530i,540i,M550i,M5",
      "X3|x3,bmw x3~30i,M40i,M,xDrive30i",
      "X5|x5,bmw x5~40i,50i,M50i,M,xDrive40i",
      "X7|x7,bmw x7~40i,50i,M60i,Alpina",
      "M3|m3,bmw m3,e46 m3,e92 m3,f80 m3,g80 m3~Base,Competition,CS,CSL",
      "M5|m5,bmw m5~Base,Competition,CS",
      "i4|i4,bmw i4~eDrive40,M50",
      "iX|ix,bmw ix~xDrive50,M60",
    ]],
    ["Mercedes-Benz", "mercedes,mercedes benz,mercedes-benz,benz,mb", [
      "G-Class|g class,g-class,g wagon,gwagen,g550,g63,w463~G550,G63,AMG,G500,G 550,G 63",
      "C-Class|c class,c-class,c300,w205~C300,C43,C63,AMG",
      "E-Class|e class,e-class,e350,w212~E350,E43,E63,AMG",
      "S-Class|s class,s-class,s550,s580~S550,S580,S63,AMG",
      "GLC|glc,glc300~GLC300,GLC43,GLC63,AMG",
      "GLE|gle,gle350~GLE350,GLE43,GLE53,GLE63,AMG",
      "GLS|gls,gls450~GLS450,GLS63,AMG",
      "Sprinter|sprinter,mercedes sprinter~144,170,2500,3500,4x4",
      "EQS|eqs,mercedes eqs~450+,580,AMG",
    ]],
    ["Porsche", "porsche", [
      "911|911,porsche 911,992,991,997,996~Carrera,Carrera S,Turbo,Turbo S,GT3,GT3 RS,GT2 RS,Targa,Cabriolet,Base,4S",
      "Cayenne|cayenne,porsche cayenne~Base,S,GTS,Turbo,Turbo GT,Hybrid",
      "Macan|macan,porsche macan~Base,S,GTS,Turbo",
      "Panamera|panamera~Base,4S,GTS,Turbo,Executive",
      "Taycan|taycan~Base,4S,Turbo,Turbo S,GTS",
      "718|718,boxster,cayman~Base,S,GTS,GT4,Spyder",
    ]],
    ["Land Rover", "land rover,landrover", [
      "Defender|defender,land rover defender,90 defender,110 defender~90,110,130,X,SE,HSE,X-Dynamic,First Edition,Carpathian",
      "Range Rover|range rover,rr~SE,HSE,Autobiography,SV,Westminster,Vogue,Sport",
      "Range Rover Sport|range rover sport,rr sport~SE,HSE,Dynamic,Autobiography,SVR",
      "Discovery|discovery,land rover discovery,LR3,LR4,lr3,lr4~SE,HSE,Metropolitan,R-Dynamic",
      "Range Rover Evoque|evoque,range rover evoque~S,SE,R-Dynamic",
      "Range Rover Velar|velar~S,SE,R-Dynamic",
    ]],
    ["Jaguar", "jaguar", [
      "F-Pace|f-pace,f pace~S,SE,R-Dynamic,SVR",
      "F-Type|f-type,f type~Base,R-Dynamic,SVR,V6,V8",
      "XF|xf,jaguar xf~Premium,Prestige,Portfolio,S",
      "XJ|xj,jaguar xj~L,Supercharged,XJR",
    ]],
    ["Volvo", "volvo", [
      "XC90|xc90~Momentum,R-Design,Inscription,Recharge,Ultimate",
      "XC60|xc60~Momentum,R-Design,Inscription,Recharge",
      "XC40|xc40~Momentum,R-Design,Inscription,Recharge",
      "V60|v60~Momentum,R-Design,Inscription,Polestar",
      "V90|v90~Cross Country,R-Design,Inscription",
      "EX30|ex30~Core,Plus,Ultra",
      "240|240,volvo 240",
    ]],
    ["Mazda", "mazda", [
      "CX-5|cx-5,cx5~Sport,Touring,Grand Touring,Carbon Edition,Turbo,Signature",
      "CX-50|cx-50,cx50~Select,Preferred,Premium,Turbo,Meridian",
      "CX-90|cx-90,cx90~Select,Preferred,Premium,PHEV,Turbo S",
      "CX-9|cx-9,cx9~Sport,Touring,Grand Touring,Signature",
      "MX-5 Miata|mx-5,miata,mx5,mazda miata~Sport,Club,Grand Touring,RF,ND,NA,NB,NC",
      "Mazda3|mazda3,mazda 3~S,Select,Preferred,Premium,Turbo",
      "Mazda6|mazda6,mazda 6~Sport,Touring,Grand Touring,Signature",
      "B-Series|b-series,b2000,b2200,b2600,mazda b series",
    ]],
    ["Lexus", "lexus", [
      "GX|gx470,gx460,gx550,lexus gx~470,460,550,Base,Premium,Luxury,Overtrail",
      "LX|lx470,lx570,lx600,lexus lx~470,570,600,Base,Sport,Luxury",
      "RX|rx350,rx450,rx500,lexus rx~350,450h,500h,F Sport,Luxury",
      "NX|nx200,nx300,nx350,lexus nx~200,300,350,450h,F Sport",
      "IS|is250,is300,is350,lexus is~250,300,350,F,500",
      "ES|es350,es300h,lexus es~350,300h,F Sport",
      "LC|lc500,lexus lc~500,500h",
      "TX|tx350,tx500,lexus tx~350,500h,550h+",
    ]],
    ["Acura", "acura", [
      "MDX|mdx~Base,Technology,A-Spec,Advance,Type S",
      "RDX|rdx~Base,Technology,A-Spec,Advance",
      "TLX|tlx~Base,Technology,A-Spec,Type S",
      "Integra|integra~Base,A-Spec,Type S",
      "NSX|nsx~Base,Type S",
    ]],
    ["Infiniti", "infiniti", [
      "QX60|qx60~Pure,Luxe,Sensory,Autograph",
      "QX80|qx80~Luxe,Sensory,Autograph",
      "QX50|qx50~Pure,Luxe,Essential,Sensory",
      "Q50|q50~Pure,Luxe,Sport,Red Sport",
      "G35|g35~Base,Sport,Journey",
      "FX35|fx35,fx45~Base,Sport",
    ]],
    ["Cadillac", "cadillac,caddy", [
      "Escalade|escalade,escalade esv~Luxury,Premium Luxury,Sport,Platinum,ESV,V",
      "CT5|ct5~Luxury,Premium Luxury,Sport,V,Blackwing",
      "CT4|ct4~Luxury,Sport,V,Blackwing",
      "XT5|xt5~Luxury,Premium Luxury,Sport",
      "Lyriq|lyriq~Tech,Luxury,Sport",
      "CTS-V|cts-v,ctsv~Base",
    ]],
    ["Lincoln", "lincoln", [
      "Navigator|navigator~Base,Reserve,Black Label,L",
      "Aviator|aviator~Base,Reserve,Black Label,Grand Touring",
      "Nautilus|nautilus~Base,Reserve,Black Label",
      "Corsair|corsair~Base,Reserve,Grand Touring",
      "Continental|continental,lincoln continental",
      "Town Car|town car",
    ]],
    ["Buick", "buick", [
      "Enclave|enclave~Essence,Premium,Avenir",
      "Envision|envision~Preferred,Essence,Avenir",
      "Encore|encore,encore gx~Base,Preferred,Sport Touring,Avenir",
      "LaCrosse|lacrosse~Base,Essence,Premium,Avenir",
    ]],
    ["Chrysler", "chrysler", [
      "300|300,chrysler 300,300c~Touring,Limited,300S,300C,SRT8",
      "Pacifica|pacifica~Touring,Touring L,Limited,Pinnacle,Hybrid",
      "PT Cruiser|pt cruiser,ptcruiser~Base,Touring,GT",
      "Town & Country|town and country,town & country~LX,Touring,Limited",
    ]],
    ["Pontiac", "pontiac", [
      "Firebird|firebird,trans am,trans-am~Base,Formula,Trans Am,WS6",
      "GTO|gto,pontiac gto~Base,Judge",
      "G8|g8,pontiac g8~Base,GT,GXP",
      "Grand Prix|grand prix~Base,GT,GTP",
    ]],
    ["Hummer", "hummer", [
      "H2|h2,hummer h2~Base,Luxury,SUT",
      "H3|h3,hummer h3~Base,Luxury,Alpha,H3T",
      "H1|h1,hummer h1",
    ]],
    ["Mitsubishi", "mitsubishi", [
      "Outlander|outlander~ES,SE,SEL,GT,PHEV,Sport",
      "Lancer|lancer,evolution,evo,evo 8,evo 9,evo x~ES,SE,Ralliart,Evolution,GSR,MR",
      "Montero|montero,pajero~Base,LS,Limited",
      "Delica|delica,mitsubishi delica",
    ]],
    ["Suzuki", "suzuki", [
      "Jimny|jimny,suzuki jimny~Base,GL,Sierra",
      "Samurai|samurai,suzuki samurai",
      "Sidekick|sidekick,suzuki sidekick",
      "Vitara|vitara,grand vitara",
    ]],
    ["Isuzu", "isuzu", [
      "D-Max|d-max,dmax,isuzu dmax",
      "MU-X|mu-x,mux",
      "Rodeo|rodeo,isuzu rodeo",
    ]],
    ["Mini", "mini,mini cooper", [
      "Cooper|cooper,mini cooper~Base,S,SE,John Cooper Works,JCW,Clubman",
      "Countryman|countryman~Base,S,ALL4,JCW",
    ]],
    ["Fiat", "fiat", [
      "500|fiat 500,500e,500c~Pop,Sport,Lounge,Abarth",
      "124 Spider|124 spider,fiat 124~Classica,Lusso,Abarth",
    ]],
    ["Alfa Romeo", "alfa romeo,alfa", [
      "Giulia|giulia~Base,Sprint,Ti,Veloce,Quadrifoglio",
      "Stelvio|stelvio~Base,Sprint,Ti,Veloce,Quadrifoglio",
    ]],
    ["Volvo Trucks", "scania,kenworth,peterbilt,freightliner,mack", []],
    ["Genesis", "genesis", [
      "GV70|gv70~2.5T,3.5T,Sport,Advanced",
      "GV80|gv80~2.5T,3.5T,Advanced,Prestige",
      "G70|g70~2.0T,3.3T,Sport,Advanced",
      "G80|g80~2.5T,3.5T,Advanced,Prestige",
    ]],
    ["Polestar", "polestar", [
      "Polestar 2|polestar 2,polestar2~Long Range,Dual Motor,Performance",
      "Polestar 3|polestar 3~Long Range,Performance",
    ]],
    ["Lucid", "lucid", ["Air|lucid air~Pure,Touring,Grand Touring,Sapphire"]],
    ["Scion", "scion", ["tC|tc,scion tc", "xB|xb,scion xb", "FR-S|frs,fr-s,scion fr-s"]],
    ["Saturn", "saturn", ["Sky|saturn sky", "Vue|saturn vue"]],
    ["Saab", "saab", ["9-3|9-3,saab 93", "9-5|9-5,saab 95"]],
    ["Opel", "opel,vauxhall", ["Astra|astra", "Corsa|corsa", "Insignia|insignia"]],
    ["Holden", "holden", ["Commodore|commodore", "Ute|holden ute"]],
    ["International", "international harvester", ["Scout|scout,international scout,scout ii"]],
    ["BYD", "byd", ["Shark|byd shark,shark 6", "Seal|byd seal", "Atto 3|atto 3,yuan plus", "Dolphin|byd dolphin"]],
    ["MG", "mg", ["MG4|mg4,mg 4", "ZS|mg zs", "HS|mg hs"]],
    ["GWM", "gwm,great wall,haval", ["Cannon|gwm cannon", "Haval H6|haval h6"]],
    ["Ferrari", "ferrari", ["488|488,488 gtb", "F8|f8 tributo", "SF90|sf90", "Roma|roma,ferrari roma"]],
    ["Lamborghini", "lamborghini,lambo", ["Urus|urus", "Huracan|huracan,huracán", "Aventador|aventador"]],
    ["Bentley", "bentley", ["Continental GT|continental gt", "Bentayga|bentayga"]],
    ["Rolls-Royce", "rolls royce,rolls-royce", ["Cullinan|cullinan", "Ghost|ghost,rolls royce ghost"]],
    ["Maserati", "maserati", ["Ghibli|ghibli", "Levante|levante"]],
    ["Aston Martin", "aston martin,aston", ["DB11|db11", "DBX|dbx"]],
    ["McLaren", "mclaren", ["720S|720s", "P1|p1"]],
    /* ---- 农机 / UTV /  Powersports：参考界面示例中的 Kubota、John Deere 等 ---- */
    ["Kubota", "kubota", [
      "RTV-X1100C|rtv-x1100c,rtv x1100c,rtvx1100c,rtv1100c",
      "RTV-X900|rtv-x900,rtv x900,rtvx900",
      "RTV 900|rtv 900,rtv900", "RTV 500|rtv 500,rtv500",
      "BX Series|bx2380,bx2680,bx25d,bx1880,bx series",
      "L Series|l2501,l3901,l4701,l3301,l series",
      "M Series|m6060,m7060,m4,m5,m6,m series",
      "SVL|svl75,svl95,svl65", "U Series|u17,u35,u55",
      "KX Series|kx040,kx057,kx080",
    ]],
    ["John Deere", "john deere,johndeere,deere,jd", [
      "1025R|1025r,1025 r", "1023E|1023e", "2025R|2025r", "2032R|2032r", "2038R|2038r",
      "3025E|3025e", "3032E|3032e", "3038E|3038e", "3046R|3046r", "4052M|4052m", "4066M|4066m",
      "Gator|gator,xuv 835,xuv 865,xuv590e,hpx815e,rsx860,gator xuv",
      "S Series|s130,s170,s240,s100", "X Series|x350,x380,x590,x738",
      "5 Series|5075e,5090e,5100e", "6 Series|6130m,6155m",
    ]],
    ["Polaris", "polaris", [
      "Ranger|ranger xp 1000,ranger 1000,ranger xp,ranger 570,ranger crew,polaris ranger",
      "RZR|rzr xp 1000,rzr 900,rzr pro xp,rzr turbo,rzr 800,rzr xp 4",
      "General|polaris general,general xp 1000", "Sportsman|sportsman 850,sportsman 570,sportsman xp",
    ]],
    ["Can-Am", "can-am,canam,brp", [
      "Defender|defender hd10,defender max,defender hd8,can-am defender",
      "Maverick|maverick x3,maverick r,maverick sport,maverick trail",
      "Commander|commander 1000,commander max", "Outlander|outlander 850,outlander max,outlander 650",
    ]],
    ["Yamaha", "yamaha", [
      "Wolverine|wolverine x2,wolverine x4,wolverine rmax,wolverine 850",
      "YXZ|yxz1000r,yxz 1000", "Grizzly|grizzly 700", "Kodiak|kodiak 700,kodiak 450",
    ]],
    ["Kawasaki", "kawasaki", [
      "Mule|mule pro,mule 4010,mule sx,mule pro-fx,mule pro-dx",
      "Teryx|teryx4,teryx 800,teryx krx", "KRX|krx 1000",
    ]],
    ["Arctic Cat", "arctic cat", ["Wildcat|wildcat xx,wildcat 1000", "Prowler|prowler pro,prowler 500"]],
    ["CFMOTO", "cfmoto", ["UForce|uforce 1000,uforce 600,uforce 500", "ZForce|zforce 950,zforce 800"]],
    ["Bobcat", "bobcat", ["S Series|s590,s650,s770,s76,s64", "T Series|t590,t770,t76", "E Series|e35,e42,e50"]],
    ["Case IH", "case ih,case", ["Farmall|farmall 75c,farmall 105c,farmall 50", "Maxxum|maxxum 125,maxxum 150"]],
    ["New Holland", "new holland", ["Workmaster|workmaster 75,workmaster 50", "Boomer|boomer 50,boomer 55"]],
    ["Mahindra", "mahindra", ["Roxor|roxor", "1620|1620 hst,mahindra 1620", "4540|4540 4wd"]],
    // —— 紧凑型拖拉机 / 园林机械 / 水上与雪地动力（这类频道常同时拍车与农机）——
    ["Kioti", "kioti", ["CK2610|ck2610,ck 2610", "CK3510|ck3510", "DK5310|dk5310", "NX4510|nx4510,nx 4510"]],
    ["Yanmar", "yanmar", ["YT235|yt235,yt 235", "YT359|yt359", "SA424|sa424", "YM Series|ym series"]],
    ["LS Tractor", "ls tractor,ls mtron", ["MT225|mt225,mt 225", "MT235|mt235", "XR4145|xr4145"]],
    ["TYM", "tym", ["T264|t264", "T574|t574"]],
    ["Scag", "scag", ["Tiger Cat|tiger cat", "Turf Tiger|turf tiger", "Cheetah|cheetah", "Liberty Z|liberty z"]],
    ["Gravely", "gravely", ["ZT HD|zt hd", "Pro-Turn|pro turn,pro-turn", "Atlas|atlas"]],
    ["Exmark", "exmark", ["Lazer Z|lazer z", "Radius|radius"]],
    ["Toro", "toro", ["TimeCutter|timecutter", "Titan|titan zx"]],
    ["Sea-Doo", "sea-doo,seadoo,sea doo", ["Switch|switch", "Spark|spark", "RXT|rxt", "GTI|gti"]],
    ["Ski-Doo", "ski-doo,skidoo,ski doo", ["Summit|summit", "Renegade|renegade", "MXZ|mxz"]],
    ["Textron", "textron,arctic cat off road", ["Stampede|stampede", "Alterra|alterra"]],
    ["Massimo", "massimo", ["T-Boss|t-boss,tboss", "MSU|msu 500"]],
    ["Hisun", "hisun", ["Sector|sector", "Strike|strike 800"]],
    ["Segway", "segway", ["Villain|villain", "UT10|ut10"]],
    ["Caterpillar", "caterpillar", ["Skid Steer|skid steer,cat 246,cat 262", "Compact Track Loader|compact track loader,299d3"]],
    ["Takeuchi", "takeuchi", ["TL Series|tl12,tl10,tl8", "TB Series|tb260,tb240"]],
    ["Gehl", "gehl", ["R Series|r190,r220", "V Series|v270"]],
    ["ASV", "asv", ["RT Series|rt75,rt120,rt135"]],
    ["JCB", "jcb", ["Skid Steer|jcb 3ts,3ts-8t", "Telehandler|telehandler,525-60"]],
    ["Komatsu", "komatsu", ["WA Series|wa320,wa270", "PC Series|pc88,pc138"]],
    ["Husqvarna", "husqvarna", ["Zero Turn|mz 54,z254", "Chainsaw|chainsaw,450 rancher", "Automower|automower"]],
    ["Stihl", "stihl", ["Chainsaw|ms 271,ms 261,ms 500i", "Trimmer|fs 91,fs 131", "Blower|br 600"]],
    ["Echo", "echo", ["Chainsaw|cs 590,cs 400", "Trimmer|srm 225", "Blower|pb 580t"]],
    ["Cub Cadet", "cub cadet", ["Ultima|ultima zt1,zt2", "X1|x1 enduro", "ZTS|zts2"]],
    ["Ariens", "ariens", ["Zoom|zoom 42,zoom 52", "Deluxe|deluxe 28", "Edge|edge 52"]],
    ["Ferris", "ferris", ["ISX|isx 800,isx 2200", "ZX|zx 52"]],
    ["Wright", "wright", ["Stander|stander zk,stander i", "Sport|sport 52"]],
    ["EGO", "ego power,ego tools", ["Select Cut|select cut", "Z6|z6 zero turn"]],
    ["Big Tex", "big tex", ["14PI|14pi", "70CH|70ch", "Car Hauler|car hauler"]],
    ["PJ Trailers", "pj trailers,pj trailer", ["T6|t6 dump", "CE|ce equipment", "Utility|utility trailer"]],
    ["Load Trail", "load trail", ["CH|ch carhauler", "DT|dt dump"]],
    ["Aluma", "aluma", ["8214|8214 utility", "UTV|utv trailer"]],
    ["Diamond C", "diamond c", ["GMAX|gmax", "Dump|dump trailer"]],
    ["Winnebago", "winnebago", ["Revel|revel", "Solva|solva", "View|view 24"]],
    ["Airstream", "airstream", ["Basecamp|basecamp", "Flying Cloud|flying cloud", "International|international 25"]],
    ["Jayco", "jayco", ["Jay Flight|jay flight", "White Hawk|white hawk"]],
    ["Grand Design", "grand design", ["Imagine|imagine", "Momentum|momentum", "Transcend|transcend"]],
    ["Forest River", "forest river", ["Rockwood|rockwood", "Geo Pro|geo pro", "No Boundaries|no boundaries"]],
    ["Harley-Davidson", "harley-davidson,harley davidson,harley", ["Street Glide|street glide", "Road Glide|road glide", "Sportster|sportster", "Pan America|pan america"]],
    ["Indian", "indian motorcycle", ["Chieftain|chieftain", "Scout|scout", "FTR|ftr 1200"]],
    ["Ducati", "ducati", ["Multistrada|multistrada", "Panigale|panigale", "Scrambler|scrambler"]],
    ["KTM", "ktm", ["390 Adventure|390 adventure", "690 Enduro|690 enduro", "1290|1290 super adventure"]],
    ["Triumph", "triumph motorcycles", ["Tiger|tiger 900", "Bonneville|bonneville", "Scrambler|scrambler 1200"]],
    ["Royal Enfield", "royal enfield", ["Himalayan|himalayan", "Interceptor|interceptor 650", "Classic|classic 350"]],
    ["Chery", "chery", ["Tiggo|tiggo 8,tiggo 7", "Arrizo|arrizo"]],
    ["Geely", "geely", ["Coolray|coolray", "Tugella|tugella", "Azkarra|azkarra"]],
    ["Haval", "haval", ["H6|haval h6", "Jolion|jolion"]],
    ["Tank", "tank 300,tank 500,gwm tank", ["Tank 300|tank 300", "Tank 500|tank 500"]],
    ["Changan", "changan", ["CS75|cs75", "Hunter|hunter"]],
    ["JAC", "jac", ["T8|jac t8", "N Series|n series"]],
    ["Maxus", "maxus,ldv", ["T60|t60", "Deliver 9|deliver 9"]],
    ["Lotus", "lotus", ["Emira|emira", "Evora|evora", "Elise|elise"]],
    ["Fisker", "fisker", ["Ocean|ocean extreme,ocean one"]],
    ["VinFast", "vinfast", ["VF 8|vf 8", "VF 9|vf 9"]],
    ["NIO", "nio", ["ES6|es6", "ET5|et5"]],
    ["Zeekr", "zeekr", ["001|zeekr 001", "X|zeekr x"]],
    ["Hino", "hino", ["300 Series|hino 300", "L Series|l series"]],
    ["Fuso", "fuso", ["Canter|canter", "FE Series|fe 180"]],
    ["Western Star", "western star", ["47X|47x", "49X|49x"]],
  ];

  // 非乘用车的中文类型标签（仅用于展示说明，不改变识别逻辑）
  const EQUIPMENT_TYPES = {
    "Kubota": "多功能车 / 农机", "John Deere": "拖拉机 / 多功能车", "Honda": "汽车 / UTV / 摩托",
    "Polaris": "UTV / 全地形车", "Can-Am": "UTV / 全地形车",
    "Yamaha": "UTV / 全地形车", "Kawasaki": "UTV / 全地形车",
    "Arctic Cat": "UTV / 全地形车", "CFMOTO": "UTV / 全地形车",
    "Bobcat": "滑移装载机 / 工程机械", "Case IH": "农机",
    "New Holland": "农机", "Mahindra": "农机 / 越野车",
    "Kioti": "紧凑型拖拉机", "Yanmar": "紧凑型拖拉机 / 柴油机",
    "LS Tractor": "紧凑型拖拉机", "TYM": "紧凑型拖拉机",
    "Scag": "园林机械 / 零转向割草机", "Gravely": "园林机械 / 零转向割草机",
    "Exmark": "园林机械 / 零转向割草机", "Toro": "园林机械",
    "Sea-Doo": "水上摩托 / 浮筒船", "Ski-Doo": "雪地摩托",
    "Textron": "UTV / 全地形车", "Massimo": "UTV / 全地形车",
    "Hisun": "UTV / 全地形车", "Segway": "UTV / 全地形车",
    "Caterpillar": "工程机械", "Takeuchi": "工程机械", "Gehl": "工程机械",
    "ASV": "工程机械", "JCB": "工程机械", "Komatsu": "工程机械",
    "Husqvarna": "园林 / 户外动力", "Stihl": "园林 / 户外动力", "Echo": "园林 / 户外动力",
    "Cub Cadet": "园林机械", "Ariens": "园林 / 扫雪机", "Ferris": "园林机械",
    "Wright": "园林机械", "EGO": "电动园林工具",
    "Big Tex": "拖挂车", "PJ Trailers": "拖挂车", "Load Trail": "拖挂车",
    "Aluma": "拖挂车", "Diamond C": "拖挂车",
    "Winnebago": "房车", "Airstream": "房车", "Jayco": "房车",
    "Grand Design": "房车", "Forest River": "房车",
    "Harley-Davidson": "摩托车", "Indian": "摩托车", "Ducati": "摩托车",
    "KTM": "摩托车", "Triumph": "摩托车", "Royal Enfield": "摩托车",
    "Hino": "商用车 / 卡车", "Fuso": "商用车 / 卡车", "Western Star": "商用车 / 卡车",
  };

  // 这些车型名本身是常用英文/数字，必须与品牌同句出现才采信，避免噪声
  const AMBIGUOUS = new Set([
    "edge","escape","fusion","focus","fiesta","ranger","maverick","explorer","expedition","mustang",
    "charger","challenger","durango","journey","hornet","dart","magnum","ram","1500","2500","3500",
    "titan","frontier","pathfinder","rogue","pilot","passport","accord","civic","element","fit",
    "outback","legacy","ascent","baja","impala","cruze","spark","volt","blazer","traverse","trax",
    "equinox","malibu","avalanche","yukon","acadia","terrain","canyon","sierra","silverado","tahoe",
    "suburban","cobalt","trailblazer","camaro","corvette","denali","compass","patriot","liberty",
    "commander","comanche","renegade","wagoneer","cherokee","gladiator","wrangler","soul","stinger",
    "switch","spark","summit","renegade","titan","atlas","radius","cheetah","liberty","sector","strike",
    "scout","classic","tiger","ocean","view","imagine","momentum","hunter","deluxe","zoom","range","sport","h6","t8",
    "telluride","sportage","sorento","palisade","kona","elantra","sonata","golf","jetta","passat",
    "beetle","tiguan","atlas","taos","a4","a6","q5","q7","q8","r8","tt","x3","x5","x7","m3","m5",
    "ix","i4","g-class","c-class","e-class","s-class","glc","gle","gls","eqs","sprinter","cayenne",
    "macan","panamera","taycan","defender","discovery","evoque","velar","xf","xj","xc90","xc60",
    "xc40","v60","v90","cx-5","cx-50","cx-9","cx-90","miata","integra","nsx","mdx","rdx","tlx",
    "qx60","qx80","qx50","q50","g35","escalade","ct5","ct4","xt5","lyriq","navigator","aviator",
    "nautilus","corsair","continental","enclave","envision","encore","lacrosse","300","pacifica",
    "firebird","gto","g8","h2","h3","outlander","lancer","montero","jimny","samurai","sidekick",
    "cooper","countryman","giulia","stelvio","gv70","gv80","g70","g80","scout","shark","seal",
    "dolphin","cannon","ghost","urus","550","500","911","718","z","gt","gti","gt-r","3 series",
    "5 series","model 3","model y","model s","model x","r1t","r1s","bz4x","id.4","prologue",
  ]);

  /* 代际：只有在文本里明确写出代号时才填写，绝不推断 */
  const GENERATION_HINTS = [
    { re: /\b(14th|fourteenth)\s*gen(eration)?\b/i, value: "第十四代", match: "F-150", range: [2021, 2026] },
    { re: /\b(13th|thirteenth)\s*gen(eration)?\b/i, value: "第十三代", match: "F-150", range: [2015, 2020] },
    { re: /\b(jl|jlu)\b/i, value: "JL / 第四代 Wrangler (2018+)", match: "Wrangler" },
    { re: /\b(jk|jku)\b/i, value: "JK / 第三代 Wrangler (2007-2018)", match: "Wrangler" },
    { re: /\b(tj)\b/i, value: "TJ / 第二代 Wrangler (1997-2006)", match: "Wrangler" },
    { re: /\b(6th|sixth)\s*gen\b/i, value: "第六代", match: "Bronco", range: [2021, 2026] },
    { re: /\b(c8)\b/i, value: "C8 / 第八代 Corvette (2020+)", match: "Corvette" },
    { re: /\b(c7)\b/i, value: "C7 / 第七代 Corvette (2014-2019)", match: "Corvette" },
  ];

  /* --------------------------- 字典构建 --------------------------- */
  function norm(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[\u2010-\u2015]/g, "-")
      .replace(/\s*\/\s*/g, " ")
      // 保留 CJK 等 Unicode 字母/数字，只去掉标点（中文汽配关键词需要它）
      .replace(/[^\p{L}\p{N}.\-+ ]/gu, "")
      .replace(/\s+/g, " ")
      .trim();
  }
  function key(s) { return norm(s).replace(/[\s.\-]/g, ""); }

  const makes = [];      // {name, aliases, models:[]}
  const modelIndex = [];  // {alias, key, make, model, trimSet, ambiguous}
  const aliasMap = new Map(); // key(alias) -> [records]

  for (const [makeName, aliasStr, modelDefs] of RAW) {
    const make = { name: makeName, aliases: aliasStr.split(",").map(norm).filter(Boolean), models: [] };
    for (const def of modelDefs) {
      const [head, trimStr] = def.split("~");
      const [modelName, aliasList] = head.split("|");
      const aliases = [modelName, ...(aliasList || "").split(",")]
        .map(norm).filter(Boolean);
      const trims = (trimStr || "").split(",").map(norm).filter(Boolean);
      const model = {
        name: modelName.trim(),
        make: makeName,
        aliases: Array.from(new Set(aliases)),
        trims,
        // 2 字符以内的别名（X / CH / T6 ...）噪声极大，默认要求品牌同句佐证
        ambiguous: AMBIGUOUS.has(norm(modelName)) || key(modelName).length <= 2,
      };
      make.models.push(model);
      for (const a of model.aliases) {
        const rec = { alias: a, k: key(a), make: makeName, model: model.name, ambiguous: model.ambiguous };
        modelIndex.push(rec);
        if (!aliasMap.has(rec.k)) aliasMap.set(rec.k, []);
        // 同一别名可能属于多个品牌（如 1500 / GT / Z），保留全部，靠上下文消歧
        if (!aliasMap.get(rec.k).some((r) => r.make === rec.make && r.model === rec.model)) {
          aliasMap.get(rec.k).push(rec);
        }
      }
    }
    makes.push(make);
  }

  // 品牌别名索引
  const makeIndex = new Map();
  for (const make of makes) {
    for (const a of make.aliases) {
      const k = key(a);
      if (!makeIndex.has(k)) makeIndex.set(k, []);
      if (!makeIndex.get(k).includes(make.name)) makeIndex.get(k).push(make.name);
    }
  }

  // Trim 索引：全局 + 按车型
  const trimIndex = new Map();
  // Trim 原始写法（key 去掉了空格/连字符，不能直接当正则字面量用，
  // 否则 "TRD Pro" / "Type R" / "Pro-4X" / "King Ranch" 这类多词配置永远匹配不上）
  const trimSurface = new Map();
  function noteTrim(t) {
    const k = key(t);
    if (!trimSurface.has(k)) trimSurface.set(k, norm(t));
  }
  for (const make of makes) {
    for (const model of make.models) {
      for (const t of model.trims) {
        const k = key(t);
        if (!trimIndex.has(k)) trimIndex.set(k, new Set());
        trimIndex.get(k).add(model.name);
        noteTrim(t);
      }
    }
  }
  // 通用 Trim（不属于特定车型但明确是配置名）
  const GENERIC_TRIMS = [
    "base","sport","limited","premium","touring","platinum","lx","ex","se","le","xle","xse","sel",
    "gt","gt-line","gti","sr5","trd pro","trd off-road","trd sport","z71","z/28","zr2","at4","at4x",
    "denali","high country","ltz","lt","rst","wt","laramie","big horn","rebel","rubicon","sahara",
    "willys","overland","mojave","trailhawk","raptor","tremor","king ranch","lariat","xlt",
    "nismo","type r","si","amg","m sport","s-line","quadrifoglio","black edition","calligraphy",
  ];
  for (const t of GENERIC_TRIMS) {
    const k = key(t);
    if (!trimIndex.has(k)) trimIndex.set(k, new Set(["*"]));
    else trimIndex.get(k).add("*");
    noteTrim(t);
  }

  /* ------------------------- 汽配品类词库 ------------------------- */
  // [id, 中文类别, 触发词（中英文逗号分隔）, 是否高置信专属词]
  const PARTS_RAW = [
    ["led_headlight", "LED 大灯灯泡", "led headlight,led headlamp,headlight bulb,headlamp bulb,led bulb,led headlights,hid kit,halogen to led,headlight upgrade,headlight replacement,9005,9006,h11,h13,led low beam,led high beam,projector headlight,led headlight assembly,headlight housing,sequential headlight,大灯灯泡,led大灯,车灯升级,前照灯,大灯总成"],
    ["fog_light", "雾灯", "fog light,fog lights,fog lamp,fog lamps,led fog light,switchback fog,fog light kit,led fog,雾灯,雾灯总成"],
    ["reverse_light", "倒车灯", "reverse light,reverse lights,backup light,back up light,led reverse,led backup lights,reverse light kit,倒车灯,倒车辅助灯,倒车灯升级"],
    ["brake_light", "刹车灯", "brake light,brake lights,tail light,taillight,third brake light,led tail light,led tail lights,sequential tail light,tail light assembly,刹车灯,尾灯,高位刹车灯,尾灯总成"],
    ["turn_signal", "转向灯", "turn signal,turn signals,blinker,blinkers,indicator light,switchback,sequential turn signal,led turn signal,转向灯,流水转向灯,转向灯升级"],
    ["interior_light", "内饰灯", "interior light,interior lights,dome light,ambient lighting,footwell light,interior led,led interior kit,ambient light kit,footwell kit,氛围灯,内饰氛围灯,阅读灯,内饰灯套装"],
    ["offroad_light", "越野灯 / 工作灯 / 灯条", "light bar,led light bar,off road light,work light,work lights,led work light,pod light,ditch light,rock light,roof light,driving light,auxiliary light,spot light,flood light,scene light,whip light,whip lights,cube light,light pod,amber light,ditch lights,chase light,越野灯,工作灯,射灯,灯条,长条灯,a柱灯,照明升级,工作灯升级,鞭灯"],
    ["jump_starter", "应急启动电源", "jump starter,jump pack,battery jump,jump start,portable jump,jump box,booster pack,lithium jump starter,jump starter review,应急启动电源,搭电宝,启动电源"],
    ["tire_inflator", "轮胎充气泵", "tire inflator,air compressor,portable compressor,air pump,tyre inflator,tire pump,digital inflator,4 tire inflator,morrflate,充气泵,车载充气泵,打气泵,四轮充气"],
    ["battery_electrical", "电瓶及电气系统", "car battery,battery replacement,alternator,starter motor,fuse box,wiring harness,relay,auxbeam switch panel,switch panel,dual battery,battery isolator,lithium battery,agm battery,solar panel,inverter,dc dc charger,fuse block,alternator upgrade,电瓶,蓄电池,发电机,线束,保险丝盒,副电瓶,太阳能板,逆变器"],
    ["tools", "汽车维修工具", "torque wrench,impact wrench,socket set,scan tool,obd2 scanner,obd scanner,code reader,jack stands,ratchet,tool review,mechanic tool,pallet forks,pallet fork,bucket,grapple,stump grinder,post hole digger,trencher,backhoe,quick attach,3 point hitch,impact driver,die grinder,诊断仪,万用表,扭力扳手,维修工具,扳手,属具,快换"],
    ["dashcam", "行车记录仪", "dash cam,dashcam,dash camera,front and rear dash cam,mirror dash cam,dual dash cam,parking mode,hardwire kit,行车记录仪,记录仪,停车监控"],
    ["interior_accessory", "内饰配件", "seat cover,floor mat,all weather mats,steering wheel cover,center console,phone mount,cup holder,seat organizer,dashboard cover,headliner,seat covers,floor liners,console organizer,sunshade,storage box,cargo net,pet cover,内饰,脚垫,座套,方向盘套,手机支架,中控,收纳"],
    ["exterior_accessory", "外饰配件", "tonneau cover,bed cover,bed liner,running board,side step,nerf bar,fender flare,mud flap,roof rack,bug deflector,window tint,door sill,grille,bed rack,truck bed rack,hard folding cover,bed extender,tailgate assist,mud flaps,tow hitch,hitch receiver,roof basket,canopy,window visor,rain guard,tow mirrors,尾箱盖,货箱盖,踏板,挡泥板,轮眉,行李架,车顶架,贴膜,中网,拖车钩,货架,晴雨挡"],
    ["suspension", "悬挂系统", "lift kit,leveling kit,coilover,shock absorber,strut,control arm,leaf spring,air suspension,lowering kit,sway bar,long travel,level kit,shocks and struts,tie rod,ball joint,bump stop,coil spring,lift block,升高套件,绞牙避震,减震器,悬挂,平衡杆,底盘升高,长行程,球头"],
    ["exhaust", "排气系统", "exhaust,cat back,catback,axle back,muffler,headers,downpipe,exhaust tip,straight pipe,turbo back,muffler delete,resonator,排气,排气管,排气改装,消音器,尾喉"],
    ["wheels_tires", "轮胎及轮毂", "wheel and tire,new tires,off road tires,all terrain tires,mud terrain,wheel,rims,beadlock,tire review,wheel offset,spacer,35s,37s,33s,35 inch,37 inch,33 inch,35 inch tires,37 inch tires,mud tire,all terrain tire,tire size,35x12.5,wheel spacers,轮胎,轮毂,at胎,mt胎,越野胎,轮圈,轮胎尺寸"],
    ["engine_perf", "发动机性能配件", "cold air intake,air intake,tuner,ecu tune,catch can,intercooler,turbo,supercharger,throttle body,oil catch can,performance chip,cai,accessport,hp tuners,pedal commander,turbo kit,blow off valve,wastegate,turbocharger,exhaust manifold,进气,刷程序,外挂电脑,涡轮,中冷,机油透气壶,程序调校"],
    ["offroad_mod", "越野改装配件", "winch,bumper,off road bumper,skid plate,rock slider,snorkel,recovery gear,traction board,shackle,roof top tent,overland,armor,winch bumper,rock lights,recovery boards,onboard air,twin compressor,snorkel kit,bumper kit,armor,绞盘,保险杠,护板,侧杠,涉水喉,脱困板,越野改装,车载气源"],
    ["detailing", "汽车清洁及养护用品", "car wash,detail,ceramic coating,clay bar,foam cannon,pressure washer,wax,polish,interior cleaner,leather conditioner,oil change,fluid change,maintenance,service kit,filter change,grease,ppf,paint protection film,undercoating,rust proofing,ceramic spray,iron remover,tire shine,engine bay clean,洗车,镀膜,打蜡,抛光,内饰清洁,养护,维护保养,换机油,保养,底盘装甲,车衣"],
    ["other", "其他汽车配件", "car accessory,car gadget,truck accessory,auto parts,aftermarket part,mod,汽车配件,改装件,汽车用品,电气改装,电气维修,工具使用"],
  ];

  const partsCategories = PARTS_RAW.map(([id, label, words]) => ({
    id, label,
    words: words.split(",").map(norm).filter(Boolean),
  }));

  // 常见汽配/改装品牌（用于提取"具体产品名称"，不做任何适配推断）
  const PART_BRANDS = [
    "diode dynamics","morimoto","baja designs","rigid industries","kc hilites","auxbeam","lasfit",
    "sealight","fahren","hikari","sylvania","philips","osram","putco","oracle lighting","rough country",
    "bds suspension","fabtech","fox racing","bilstein","king shocks","rancho","icon vehicle dynamics",
    "old man emu","arb","smittybilt","warn","superwinch","comeup","rhino rack","yakima","thule",
    "bak industries","retrax","tonnopro","extang","weathertech","husky liners","rugged ridge",
    "n-fab","amp research","tuffy","line-x","bfgoodrich","nitto","toyo","falken","michelin",
    "cooper tires","general tire","method race wheels","fuel off-road","black rhino","xd series",
    "k&n","aem","afe power","s&b filters","banks power","edge products","diablosport","sct",
    "borla","magnaflow","flowmaster","corsa","mbm","awe tuning","noco","viair","arb compressor",
    "dewalt","milwaukee","snap-on","harbor freight","autel","launch","blue driver","fixd",
    "vantrue","viofo","blackvue","thinkware","garmin","nexar","70mai","chemical guys","adam's polishes",
    "meguiar's","turtle wax","griot's garage","sonax","carpro","gtechniq","tuff stuff","vleds",
    // 调校 / 进气 / 冷却
    "cobb tuning","cobb accessport","hp tuners","ez lynk","pedal commander","mishimoto","afe","aem intake",
    // 轮胎
    "goodyear","hankook","kumho","maxxis","mickey thompson","milestar","mastercraft","atturo","firestone",
    // 轮毂
    "kmc wheels","hostile wheels","mayhem wheels","vision wheels","icon alloys","fuel wheels",
    // 农机 / 园林属具
    "titan attachments","land pride","woods equipment","bush hog","virnig","hla attachments",
    "everything attachments","spartan mowers","bad boy mowers","kubota attachments",
    // 气源 / 电源
    "morrflate","speedflate","tire spider","antigravity batteries","odyssey battery","xs power",
  ];

  /* --------------------------- 关系 / 动作线索 --------------------------- */
  const LEX = {
    // 判定顺序很重要：先排除他人所有，再判本人所有
    family: [
      /\b(?:my|his|her|their)\s+(?:wife|husband|girlfriend|boyfriend|son|daughter|dad|father|mom|mother|brother|sister|buddy|friend|neighbor|neighbour|cousin|uncle|aunt)'s?\b/i,
      /\b(?:wife|husband|son|daughter|dad|mom|brother|sister|buddy|friend|neighbor|neighbour)'s\s+(?:car|truck|jeep|rig|ride|vehicle|build)\b/i,
      /\b(?:for|working on)\s+(?:my|his|her)\s+(?:wife|husband|dad|mom|son|daughter|brother|sister|friend|buddy)\b/i,
    ],
    customer: [
      /\bcustomer'?s?\b/i, /\bclient'?s?\b/i, /\bcame\s+in\b/i, /\bbrought\s+(?:it|this|in)\b/i,
      /\bin\s+for\s+(?:service|repair|an?\s+oil\s+change|maintenance)\b/i,
      /\b(?:shop|customer)\s+(?:truck|car|vehicle|build)\b/i,
      /\bdropped\s+off\b/i, /\b(?:another|someone else'?s?)\s+(?:truck|car|vehicle)\b/i,
    ],
    review: [
      /\btest\s+drive\b/i, /\bpress\s+(?:car|vehicle|loaner)\b/i, /\bloaner\b/i, /\brental\b/i,
      /\bborrowed\b/i, /\bwe\s+drove\b/i, /\bchecking\s+out\b/i, /\bfirst\s+look\b/i,
      /\bquick\s+review\b/i, /\breview(?:ing)?\s+(?:the|a)\b/i, /\bspotted\b/i, /\bat\s+(?:a\s+)?dealer(?:ship)?\b/i,
    ],
    project: [
      /\bproject\s+(?:car|truck|build|vehicle|part|episode|series|update)\b/i,
      /\b(?:my|our)\s+(?:long.?term\s+)?[a-z0-9\s-]{0,26}build\b/i,
      /\b(?:my|our)\s+[^.!?]{0,40}\bbuild\b/i,
      /\brestoration\b/i, /\brestor(?:ing|ed)\b/i, /\bframe.?off\b/i, /\bengine\s+swap\b/i,
      /\bongoing\s+build\b/i, /\bpart\s+\d+\s+of\s+(?:the\s+)?build\b/i, /\bgarage\s+build\b/i,
      /\bbuild\s+(?:series|part|episode|update|\d+)\b/i, /\brebuild(?:ing)?\b/i,
      /\b(?:part|ep|episode)\s+\d+\b/i,
    ],
    daily: [/\bdaily\s+driver\b/i, /\bmy\s+daily\b/i, /\bcommut(?:e|er|ing)\b/i, /\bdaily\s+driven\b/i],
    owner: [
      /\bmy\s+(?:own\s+)?(?:new\s+|old\s+)?(?:car|truck|rig|ride|vehicle|jeep|bronco|f-?150|tacoma|wrangler|build|daily)\b/i,
      /\bmy\s+\d{4}\b/i, /\bi\s+(?:bought|purchased|picked\s+up|got|own|bought\s+my)\b/i,
      /\bmy\s+own\b/i, /\bin\s+my\s+garage\b/i,
      /\bmy\s+(?:long.?term\s+)?[a-z0-9\s-]{0,24}(?:truck|car|suv|rig|build|project)\b/i,
      /\bour\s+(?:new\s+)?(?:truck|car|build|rig)\b/i, /\bi(?:'ve|\s+have)\s+had\s+(?:my|this)\b/i,
    ],
    // 明确"为别人维修"的强否定线索：即使出现 my 也不应自动判本人所有
    serviceOnly: [
      /\b(?:oil\s+change|brake\s+job|repair|fixed|serviced)\s+(?:on|for)\s+(?:a|the|this)\s+\d{4}\b/i,
      /\bwe\s+(?:installed|replaced|fixed)\s+(?:on|for)\s+(?:a|the)\b/i,
    ],
  };

  const ACTION_RULES = [
    { code: "install", label: "安装 / 改装", re: /\b(?:install|installing|installed|upgrade|upgrading|upgraded|swap|swapped|replac(?:e|ing|ed)|fit(?:ting)?|put\s+on|bolt\s+on|add(?:ing|ed)?|mount(?:ing|ed)?)\b/i },
    { code: "review", label: "测评", re: /\b(?:review|reviewing|tested|testing|unbox(?:ing)?|worth\s+it|honest\s+review)\b/i },
    { code: "compare", label: "对比", re: /\b(?:vs\.?|versus|comparison|compared|better\s+than|which\s+is|shootout)\b/i },
    { code: "repair", label: "维修", re: /\b(?:repair|repairing|fixed|fix|diagnos(?:e|is|ing)|troubleshoot|broke|failed|rebuild)\b/i },
    { code: "experience", label: "使用体验", re: /\b(?:after\s+\d+\s+(?:months?|years?)|long.?term\s+review|update|one\s+year\s+with|my\s+experience|still\s+going)\b/i },
  ];

  /* ------------------------------ 导出 ------------------------------ */
  D.makes = makes;
  D.modelIndex = modelIndex;
  D.aliasMap = aliasMap;
  D.makeIndex = makeIndex;
  D.trimIndex = trimIndex;
  D.trimSurface = trimSurface;
  D.genericTrims = GENERIC_TRIMS;
  // 歧义车型名（常用英文词），必须与品牌同句出现才采信
  D.ambiguousModels = AMBIGUOUS;
  D.generationHints = GENERATION_HINTS;
  D.partsCategories = partsCategories;
  D.partBrands = PART_BRANDS;
  D.equipmentTypes = EQUIPMENT_TYPES;
  D.lex = LEX;
  D.actionRules = ACTION_RULES;
  D.norm = norm;
  D.key = key;
  D.stats = {
    makes: makes.length,
    models: makes.reduce((n, m) => n + m.models.length, 0),
    aliases: modelIndex.length,
    trims: trimIndex.size,
    partCategories: partsCategories.length,
    partBrands: PART_BRANDS.length,
  };
})();
