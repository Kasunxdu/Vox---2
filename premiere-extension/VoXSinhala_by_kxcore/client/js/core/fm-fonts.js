/**
 * VoXසිංහල by kxcore — FM Legacy Sinhala Converter, PostScript Font Mapper & Strict Dual-Font Splitter
 * Enforces FMBasuru as primary Sinhala legacy default with zero cross-script font bleeding.
 */
(function () {
  var FM_POSTSCRIPT_MAP = {
    "fm basuru": "FMBasuru",
    "fmbasuru": "FMBasuru",
    "fm abhaya": "FMAbhaya",
    "fmabhaya": "FMAbhaya",
    "fm malithi": "FMMalithi",
    "fmmalithi": "FMMalithi",
    "fm bindumathi": "FMBindumathi",
    "fmbindumathi": "FMBindumathi",
    "fm gemunu": "FMGemunu",
    "fmgemunu": "FMGemunu",
    "fm derana": "FMDerana",
    "fmderana": "FMDerana",
    "fm samantha": "FMSamantha",
    "fmsamantha": "FMSamantha",
    "fm rajantha": "FMRajantha",
    "fmrajantha": "FMRajantha",
    "fm sandhya": "FMSandhya",
    "fmsandhya": "FMSandhya",
    "fm ganga": "FMGanga",
    "fmganga": "FMGanga",
    "fm arjunn": "FMArjunn",
    "fmarjunn": "FMArjunn",
    "fm emanee": "FMEmanee",
    "fmemanee": "FMEmanee"
  };

  var FM_DISPLAY_ALIASES = {
    "FMBasuru": "FM Basuru",
    "FMAbhaya": "FM Abhaya",
    "FMMalithi": "FM Malithi",
    "FMBindumathi": "FM Bindumathi",
    "FMGemunu": "FM Gemunu",
    "FMDerana": "FM Derana",
    "FMSamantha": "FM Samantha",
    "FMRajantha": "FM Rajantha",
    "FMSandhya": "FM Sandhya",
    "FMGanga": "FM Ganga",
    "FMArjunn": "FM Arjunn",
    "FMEmanee": "FM Emanee"
  };

  var FM_RULES = [
    [/ක්‍ෂ්‍යෝ/g, "fCIHda"],
    [/ක්‍ෂ්‍යො/g, "fCIHd"],
    [/ක්‍ෂ්‍යෙ/g, "fCIH"],
    [/ක්‍ෂ්‍රෝ/g, "fCI%da"],
    [/ක්‍ෂෝ/g, "fCIda"],
    [/ක්‍ෂො/g, "fCId"],
    [/ක්‍ෂේ/g, "fCIa"],
    [/ක්‍ෂෙ/g, "fCI"],
    [/ක්‍ෂ/g, "CI"],
    [/ක්ෂ/g, "CI"],

    [/ෂ්‍යෝ/g, "fIHda"], [/ඡ්‍යෝ/g, "fPHda"], [/ඪ්‍යෝ/g, "fVHda"], [/ඝ්‍යෝ/g, "f>Hda"],
    [/ඛ්‍යෝ/g, "fLHda"], [/ළ්‍යෝ/g, "f<Hda"], [/ඵ්‍යෝ/g, "fMHda"], [/ඨ්‍යෝ/g, "fGHda"],
    [/ශ්‍යෝ/g, "fYHda"], [/බ්‍යෝ/g, "fnHda"], [/ච්‍යෝ/g, "fpHda"], [/ඩ්‍යෝ/g, "fvHda"],
    [/ෆ්‍යෝ/g, "f*Hda"], [/ග්‍යෝ/g, "f.Hda"], [/ජ්‍යෝ/g, "fcHda"], [/ක්‍යෝ/g, "flHda"],
    [/ල්‍යෝ/g, "f,Hda"], [/ම්‍යෝ/g, "fuHda"], [/න්‍යෝ/g, "fkHda"], [/ප්‍යෝ/g, "fmHda"],
    [/ද්‍යෝ/g, "foHda"], [/ස්‍යෝ/g, "fiHda"], [/ට්‍යෝ/g, "fgHda"], [/ව්‍යෝ/g, "fjHda"],
    [/ත්‍යෝ/g, "f;Hda"], [/භ්‍යෝ/g, "fNHda"], [/ධ්‍යෝ/g, "fOHda"], [/ථ්‍යෝ/g, "f:Hda"],

    [/ෂ්‍යො/g, "fIHd"], [/ශ්‍යො/g, "fYHd"], [/ඛ්‍යො/g, "fLHd"], [/බ්‍යො/g, "fnHd"],
    [/ව්‍යො/g, "fjHd"], [/ඩ්‍යො/g, "fvHd"], [/ෆ්‍යො/g, "f*Hd"], [/ග්‍යො/g, "f.Hd"],
    [/ජ්‍යො/g, "fcHd"], [/ක්‍යො/g, "flHd"], [/ම්‍යො/g, "fuHd"], [/ප්‍යො/g, "fmHd"],
    [/ද්‍යො/g, "foHd"], [/ස්‍යො/g, "fiHd"], [/ට්‍යො/g, "fgHd"], [/ත්‍යො/g, "f;Hd"],
    [/භ්‍යො/g, "fNHd"], [/ධ්‍යො/g, "fOHd"], [/ථ්‍යො/g, "f:Hd"],

    [/ෂ්‍යෙ/g, "fIH"], [/ඡ්‍යෙ/g, "fPH"], [/ළ්‍යෙ/g, "f<H"], [/ණ්‍යෙ/g, "fKH"],
    [/ච්‍යෙ/g, "fpH"], [/ල්‍යෙ/g, "f,H"], [/න්‍යෙ/g, "fkH"], [/ශ්‍යෙ/g, "fYH"],
    [/ඛ්‍යෙ/g, "fLH"], [/බ්‍යෙ/g, "fnH"], [/ඩ්‍යෙ/g, "fvH"], [/ෆ්‍යෙ/g, "f*H"],
    [/ග්‍යෙ/g, "f.H"], [/ජ්‍යෙ/g, "fcH"], [/ක්‍යෙ/g, "flH"], [/ම්‍යෙ/g, "fuH"],
    [/ප්‍යෙ/g, "fmH"], [/ද්‍යෙ/g, "foH"], [/ස්‍යෙ/g, "fiH"], [/ට්‍යෙ/g, "fgH"],
    [/ව්‍යෙ/g, "fjH"], [/ත්‍යෙ/g, "f;H"], [/භ්‍යෙ/g, "fNH"], [/ධ්‍යෙ/g, "fOH"], [/ථ්‍යෙ/g, "f:H"],

    [/ශ්‍රී/g, "Y%S"], [/ප්‍රෞ/g, "fm%!"],
    [/ෂ්‍රෝ/g, "fI%da"], [/ඝ්‍රෝ/g, "f>%da"], [/ශ්‍රෝ/g, "fY%da"], [/බ්‍රෝ/g, "fn%da"],
    [/ඩ්‍රෝ/g, "fv%da"], [/ෆ්‍රෝ/g, "f*%da"], [/ග්‍රෝ/g, "f.%da"], [/ක්‍රෝ/g, "fl%da"],
    [/ප්‍රෝ/g, "fm%da"], [/ද්‍රෝ/g, "føda"], [/ස්‍රෝ/g, "fi%da"], [/ට්‍රෝ/g, "fg%da"], [/ත්‍රෝ/g, "f;%da"],

    [/ශ්‍රො/g, "fY%d"], [/ඩ්‍රො/g, "fv%d"], [/ෆ්‍රො/g, "f*%d"], [/ග්‍රො/g, "f.%d"],
    [/ක්‍රො/g, "fl%d"], [/ප්‍රො/g, "fm%d"], [/ද්‍රො/g, "fød"], [/ස්‍රො/g, "fi%d"],
    [/ට්‍රො/g, "fg%d"], [/ත්‍රො/g, "f;%d"],

    [/ශ්‍රේ/g, "fYa%"], [/බ්‍රේ/g, "fí%"], [/ඩ්‍රේ/g, "fâ%"], [/ෆ්‍රේ/g, "f*a%"],
    [/ග්‍රේ/g, "f.a%"], [/ක්‍රේ/g, "fla%"], [/ප්‍රේ/g, "fma%"], [/ද්‍රේ/g, "føa"],
    [/ස්‍රේ/g, "fia%"], [/ත්‍රේ/g, "f;a%"], [/ධ්‍රේ/g, "fè%"],

    [/ෂ්‍රෙ/g, "fI%"], [/ශ්‍රෙ/g, "fY%"], [/බ්‍රෙ/g, "fn%"], [/ෆ්‍රෙ/g, "f*%"],
    [/ග්‍රෙ/g, "f.%"], [/ක්‍රෙ/g, "fl%"], [/ප්‍රෙ/g, "fm%"], [/ද්‍රෙ/g, "fø"],
    [/ස්‍රෙ/g, "fi%"], [/ත්‍රෙ/g, "f;%"], [/භ්‍රෙ/g, "fN%"], [/ධ්‍රෙ/g, "fO%"],

    [/ත්‍රෛ/g, "ff;%"], [/ශෛ/g, "ffY"], [/චෛ/g, "ffp"], [/ජෛ/g, "ffc"],
    [/නෛ/g, "ffk"], [/කෛ/g, "ffl"], [/මෛ/g, "ffu"], [/පෛ/g, "ffm"],
    [/දෛ/g, "ffo"], [/තෛ/g, "ff;"], [/ධෛ/g, "ffO"], [/වෛ/g, "ffj"],

    [/්‍ය/g, "H"], [/්‍ර/g, "%"],

    [/ෂෞ/g, "fI!"], [/ඡෞ/g, "fP!"], [/ශෞ/g, "fY!"], [/බෞ/g, "fn!"],
    [/චෞ/g, "fp!"], [/ඩෞ/g, "fv!"], [/ෆෞ/g, "f*!"], [/ගෞ/g, "f.!"],
    [/ජෞ/g, "fc!"], [/කෞ/g, "fl!"], [/ලෞ/g, "f,!"], [/මෞ/g, "fu!"],
    [/නෞ/g, "fk!"], [/පෞ/g, "fm!"], [/දෞ/g, "fo!"], [/රෞ/g, "fr!"],
    [/සෞ/g, "fi!"], [/ටෞ/g, "fg!"], [/තෞ/g, "f;!"], [/භෞ/g, "fN!"], [/ඤෞ/g, "f[!"],

    [/ෂෝ/g, "fIda"], [/ඹෝ/g, "fUda"], [/ඡෝ/g, "fPda"], [/ඪෝ/g, "fVda"],
    [/ඝෝ/g, "f>da"], [/ඛෝ/g, "fLda"], [/ළෝ/g, "f<da"], [/ඟෝ/g, "f`yda"],
    [/ණෝ/g, "fKda"], [/ඵෝ/g, "fMda"], [/ඨෝ/g, "fGda"], [/ඬෝ/g, "f~da"],
    [/ශෝ/g, "fYda"], [/ඥෝ/g, "f{da"], [/ඳෝ/g, "f|da"], [/බෝ/g, "fnda"],
    [/චෝ/g, "fpda"], [/ඩෝ/g, "fvda"], [/ෆෝ/g, "f*da"], [/ගෝ/g, "f.da"],
    [/හෝ/g, "fyda"], [/ජෝ/g, "fcda"], [/කෝ/g, "flda"], [/ලෝ/g, "f,da"],
    [/මෝ/g, "fuda"], [/නෝ/g, "fkda"], [/පෝ/g, "fmda"], [/දෝ/g, "foda"],
    [/රෝ/g, "frda"], [/සෝ/g, "fida"], [/ටෝ/g, "fgda"], [/වෝ/g, "fjda"],
    [/තෝ/g, "f;da"], [/භෝ/g, "fNda"], [/යෝ/g, "fhda"], [/ඤෝ/g, "f[da"],
    [/ධෝ/g, "fOda"], [/ථෝ/g, "f:da"],

    [/ෂො/g, "fId"], [/ඹො/g, "fUd"], [/ඡො/g, "fPd"], [/ඪො/g, "fVd"],
    [/ඝො/g, "f>d"], [/ඛො/g, "fLd"], [/ළො/g, "f<d"], [/ඟො/g, "f`yd"],
    [/ණො/g, "fKd"], [/ඵො/g, "fMd"], [/ඨො/g, "fGd"], [/ඬො/g, "f~d"],
    [/ශො/g, "fYd"], [/ඥො/g, "f{d"], [/ඳො/g, "f|d"], [/බො/g, "fnd"],
    [/චො/g, "fpd"], [/ඩො/g, "fvd"], [/ෆො/g, "f*d"], [/ගො/g, "f.d"],
    [/හො/g, "fyd"], [/ජො/g, "fcd"], [/කො/g, "fld"], [/ලො/g, "f,d"],
    [/මො/g, "fud"], [/නො/g, "fkd"], [/පො/g, "fmd"], [/දො/g, "fod"],
    [/රො/g, "frd"], [/සො/g, "fid"], [/ටො/g, "fgd"], [/වො/g, "fjd"],
    [/තො/g, "f;d"], [/භො/g, "fNd"], [/යො/g, "fhd"], [/ඤො/g, "f[d"],
    [/ධො/g, "fOd"], [/ථො/g, "f:d"],

    [/ෂේ/g, "fIa"], [/ඹේ/g, "fò"], [/ඡේ/g, "fþ"], [/ඪේ/g, "fVa"],
    [/ඝේ/g, "f>a"], [/ඛේ/g, "fÄ"], [/ළේ/g, "f<a"], [/ඟේ/g, "f`ya"],
    [/ණේ/g, "fKa"], [/ඵේ/g, "fMa"], [/ඨේ/g, "fGa"], [/ඬේ/g, "få"],
    [/ශේ/g, "fYa"], [/ඥේ/g, "f{a"], [/ඳේ/g, "f|a"], [/බේ/g, "fí"],
    [/චේ/g, "fÉ"], [/ඩේ/g, "fâ"], [/ෆේ/g, "f*a"], [/ගේ/g, "f.a"],
    [/හේ/g, "fya"], [/පේ/g, "fma"], [/කේ/g, "fla"], [/ලේ/g, "f,a"],
    [/මේ/g, "fï"], [/නේ/g, "fka"], [/ජේ/g, "fÊ"], [/දේ/g, "foa"],
    [/රේ/g, "f¾"], [/සේ/g, "fia"], [/ටේ/g, "fÜ"], [/වේ/g, "fõ"],
    [/තේ/g, "f;a"], [/භේ/g, "fNa"], [/යේ/g, "fha"], [/ඤේ/g, "f[a"],
    [/ධේ/g, "fè"], [/ථේ/g, "f:a"],

    [/ෂෙ/g, "fI"], [/ඹෙ/g, "fU"], [/ඓ/g, "ft"], [/ඡෙ/g, "fP"],
    [/ඪෙ/g, "fV"], [/ඝෙ/g, "f>"], [/ඛෙ/g, "fL"], [/ළෙ/g, "f<"],
    [/ඟෙ/g, "f`y"], [/ණෙ/g, "fK"], [/ඵෙ/g, "fM"], [/ඨෙ/g, "fG"],
    [/ඬෙ/g, "f~"], [/ශෙ/g, "fY"], [/ඥෙ/g, "f{"], [/ඳෙ/g, "f|"],
    [/බෙ/g, "fn"], [/චෙ/g, "fp"], [/ඩෙ/g, "fv"], [/ෆෙ/g, "f*"],
    [/ගෙ/g, "f."], [/හෙ/g, "fy"], [/ජෙ/g, "fc"], [/කෙ/g, "fl"],
    [/ලෙ/g, "f,"], [/මෙ/g, "fu"], [/නෙ/g, "fk"], [/පෙ/g, "fm"],
    [/දෙ/g, "fo"], [/රෙ/g, "fr"], [/සෙ/g, "fi"], [/ටෙ/g, "fg"],
    [/වෙ/g, "fj"], [/තෙ/g, "f;"], [/භෙ/g, "fN"], [/යෙ/g, "fh"],
    [/ඤෙ/g, "f["], [/ධෙ/g, "fO"], [/ථෙ/g, "f:"],

    [/තු/g, ";="], [/ගු/g, ".="], [/කු/g, "l="], [/භු/g, "N="], [/ශු/g, "Y="], [/ෂු/g, "I="],
    [/තූ/g, ";+"], [/ගූ/g, ".+"], [/කූ/g, "l+"], [/භූ/g, "N+"], [/ශූ/g, "Y+"], [/ෂූ/g, "I+"],
    [/රු/g, "re"], [/රූ/g, "rE"], [/දු/g, "ÿ"], [/දූ/g, "¥"],
    [/ඳු/g, "÷"], [/ඳූ/g, "ª"], [/ලු/g, "Æ"], [/ලූ/g, "¨"],
    [/ළු/g, "¿"], [/ඤු/g, "™"],

    [/ආ/g, "wd"], [/ඇ/g, "we"], [/ඈ/g, "wE"], [/ඌ/g, "W!"], [/ඖ/g, "T!"], [/ඒ/g, "ta"], [/ඕ/g, "´"],

    [/ර්‍ය/g, "©"], [/ර්/g, "¾"], [/ඳැ/g, "ƒ"], [/ඳි/g, "¢"], [/ඳී/g, "£"],
    [/දි/g, "È"], [/දී/g, "§"], [/ඨි/g, "À"], [/ඨී/g, "Á"],
    [/ඡී/g, "Â"], [/ඡි/g, "ý"], [/ඡ්/g, "þ"], [/ඛ්/g, "Ä"], [/ඛි/g, "Å"], [/ඛී/g, "Ç"],
    [/ච්/g, "É"], [/චි/g, "Ñ"], [/චී/g, "Ö"], [/ජ්/g, "Ê"], [/ජි/g, "ð"], [/ජී/g, "Ô"],
    [/රි/g, "ß"], [/රී/g, "Í"], [/ඪි/g, "Î"], [/ඪී/g, "Ð"],
    [/ථි/g, "Ó"], [/ථී/g, "Ò"], [/ඞ්/g, "Ù"], [/ඞී/g, "ü"],
    [/ඵි/g, "Ý"], [/ඵී/g, "Ú"], [/ට්/g, "Ü"], [/ටි/g, "á"], [/ටී/g, "à"],
    [/ඩ්/g, "â"], [/ඩි/g, "ä"], [/ඩී/g, "ã"], [/ඬ්/g, "å"], [/ඬි/g, "ç"], [/ඬී/g, "é"],
    [/ධ්/g, "è"], [/ධි/g, "ê"], [/ධී/g, "ë"], [/බ්/g, "í"], [/බි/g, "ì"], [/බී/g, "î"],
    [/ම්/g, "ï"], [/මි/g, "ñ"], [/මී/g, "ó"], [/ඹ්/g, "ò"], [/ඹි/g, "ô"], [/ඹී/g, "ö"],
    [/ව්/g, "õ"], [/වි/g, "ú"], [/වී/g, "ù"], [/ද්‍ර/g, "ø"], [/රැ/g, "/"], [/රෑ/g, "?"],

    [/ඟ/g, "`y"], [/ඬ/g, "~"], [/ඳ/g, "|"], [/ඥ/g, "{"], [/ඤ/g, "["], [/ළ/g, "<"],
    [/ඝ/g, ">"], [/ෂ/g, "I"], [/ං/g, "x"], [/ඃ/g, "#"], [/ඹ/g, "U"], [/ඡ/g, "P"],
    [/ඪ/g, "V"], [/ඊ/g, "B"], [/ඣ/g, "CO"], [/ඛ/g, "L"], [/ණ/g, "K"], [/ඵ/g, "M"],
    [/ඨ/g, "G"], [/ෆ/g, "*"], [/ල/g, ","], [/ථ/g, ":"], [/ත/g, ";"], [/ක‍/g, "C"],
    [/ත‍/g, "F"], [/න‍/g, "J"], [/භ/g, "N"], [/ධ/g, "O"], [/ඍ/g, "R"], [/ඔ/g, "T"],
    [/උ/g, "W"], [/ශ/g, "Y"], [/ඉ/g, "b"], [/ජ/g, "c"], [/ට/g, "g"], [/ය/g, "h"],
    [/ස/g, "i"], [/ව/g, "j"], [/න/g, "k"], [/ක/g, "l"], [/ප/g, "m"], [/බ/g, "n"],
    [/ද/g, "o"], [/ච/g, "p"], [/ර/g, "r"], [/එ/g, "t"], [/ම/g, "u"], [/ඩ/g, "v"],
    [/අ/g, "w"], [/හ/g, "y"], [/ග/g, "."],

    [/ැ/g, "e"], [/ෑ/g, "E"], [/ෙ/g, "f"], [/ු/g, "q"], [/ි/g, "s"],
    [/ූ/g, "Q"], [/ී/g, "S"], [/ෲ/g, "DD"], [/ෘ/g, "D"], [/ෟ/g, "!"], [/ා/g, "d"], [/්/g, "a"]
  ];

  function toPostScriptName(fontName) {
    if (!fontName || typeof fontName !== "string") return "";
    var trimmed = fontName.trim();
    if (!trimmed) return "";
    var key = trimmed.toLowerCase().replace(/\s+/g, " ");
    return FM_POSTSCRIPT_MAP[key] || FM_POSTSCRIPT_MAP[key.replace(/[\s\-_]+/g, "")] || trimmed;
  }

  function getDisplayAlias(fontName) {
    var ps = toPostScriptName(fontName);
    return FM_DISPLAY_ALIASES[ps] || fontName || "FMBasuru";
  }

  function isFmLegacyFont(fontName) {
    if (!fontName || typeof fontName !== "string") return false;
    var f = fontName.trim();
    if (!f || /\bLibre\b/i.test(f) || /Unicode/i.test(f)) return false;
    if (/^(FM[\s\-_]?|FMA|FMB|FMC|FMD|FMG|FMK|FMM|FMR|FMS|DL[\s\-_])/i.test(f)) {
      return true;
    }
    return /\b(Basuru|Abhaya|Bindumathi|Malithi|Derana|Samantha|Rajantha|Sandhya|Ganga|Arjunn|Emanee)\b/i.test(f);
  }

  function normalizePrimaryFontForLang(fontName, lang) {
    var f = String(fontName || "").trim();
    if (lang === "si") {
      if (!f || /^(Nirmala\s*UI|Iskoola\s*Pota)$/i.test(f)) {
        return "FMBasuru";
      }
      return isFmLegacyFont(f) ? toPostScriptName(f) : f;
    }
    if (lang === "ta") {
      return f || "Noto Sans Tamil";
    }
    return f || "Segoe UI";
  }

  function unicodeToFm(input) {
    if (!input) return "";
    var text = String(input);
    for (var i = 0; i < FM_RULES.length; i++) {
      text = text.replace(FM_RULES[i][0], FM_RULES[i][1]);
    }
    return text.replace(/[\u200C\u200D]/g, "");
  }

  function containsSinhala(str) {
    return /[\u0D80-\u0DFF]/.test(String(str || ""));
  }

  function containsTamil(str) {
    return /[\u0B80-\u0BFF]/.test(String(str || ""));
  }

  function containsEnglishTokens(str) {
    return /[A-Za-z]/.test(String(str || ""));
  }

  /**
   * Strictly splits text into clean non-bleeding script runs:
   * - English runs cover Latin words/numbers/hyphens/dots inside alphanumeric expressions (e.g., "Premiere Pro", "4K", "H.264", "Wi-Fi")
   * - Native runs cover Sinhala/Tamil script AND attached punctuation/spaces so whitespace never flips baseline/font unexpectedly.
   */
  function splitMixedScriptRuns(text, primaryLanguage, autoCodeSwitch) {
    var src = String(text || "");
    if (!src) return [];
    if (primaryLanguage === "en") {
      return [{ text: src, script: "english", isEnglish: true }];
    }
    if (autoCodeSwitch === false) {
      return [{ text: src, script: primaryLanguage || "si", isEnglish: false }];
    }

    // Match cohesive Latin/English phrases or alphanumeric tokens vs native/punctuation chunks
    var tokenRegex = /([A-Za-z0-9][A-Za-z0-9._:/+\-&']*|\s+|[^\sA-Za-z0-9]+)/g;
    var rawTokens = src.match(tokenRegex) || [src];
    var runs = [];

    for (var i = 0; i < rawTokens.length; i++) {
      var tok = rawTokens[i];
      var hasLatin = /[A-Za-z]/.test(tok);
      var isPureDigits = /^[0-9]+([.,:/-][0-9]+)*$/.test(tok);
      var isSpace = /^\s+$/.test(tok);

      var isEnglish;
      if (hasLatin) {
        isEnglish = true;
      } else if (isPureDigits) {
        // Standalone numbers next to English words keep English metrics; inside Sinhala sentences use native font unless followed/preceded by Latin
        var prevIsEng = runs.length > 0 && runs[runs.length - 1].isEnglish;
        var nextTok = i + 1 < rawTokens.length ? rawTokens[i + 1] : "";
        isEnglish = prevIsEng || /[A-Za-z]/.test(nextTok);
      } else if (isSpace) {
        var prevEng = runs.length > 0 && runs[runs.length - 1].isEnglish;
        var nextNonSpace = "";
        for (var j = i + 1; j < rawTokens.length; j++) {
          if (!/^\s+$/.test(rawTokens[j])) {
            nextNonSpace = rawTokens[j];
            break;
          }
        }
        isEnglish = prevEng && /[A-Za-z0-9]/.test(nextNonSpace);
      } else {
        isEnglish = false;
      }

      if (runs.length > 0 && runs[runs.length - 1].isEnglish === isEnglish) {
        runs[runs.length - 1].text += tok;
      } else {
        runs.push({
          text: tok,
          script: isEnglish ? "english" : (primaryLanguage || "si"),
          isEnglish: isEnglish
        });
      }
    }

    return runs;
  }

  function convertTextForFont(text, fontFamily, primaryLanguage, forceFm, autoCodeSwitch) {
    var src = String(text || "");
    if (!src) return "";
    if (!forceFm && !isFmLegacyFont(fontFamily)) return src;
    var runs = splitMixedScriptRuns(src, primaryLanguage, autoCodeSwitch !== false);
    return runs.map(function (r) {
      if (!r.isEnglish && containsSinhala(r.text)) {
        return unicodeToFm(r.text);
      }
      return r.text;
    }).join("");
  }

  window.VoxFmFonts = {
    FM_POSTSCRIPT_MAP: FM_POSTSCRIPT_MAP,
    FM_DISPLAY_ALIASES: FM_DISPLAY_ALIASES,
    toPostScriptName: toPostScriptName,
    getDisplayAlias: getDisplayAlias,
    isFmLegacyFont: isFmLegacyFont,
    normalizePrimaryFontForLang: normalizePrimaryFontForLang,
    unicodeToFm: unicodeToFm,
    containsSinhala: containsSinhala,
    containsTamil: containsTamil,
    containsEnglishTokens: containsEnglishTokens,
    splitMixedScriptRuns: splitMixedScriptRuns,
    convertTextForFont: convertTextForFont
  };
})();
