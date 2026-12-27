import type { Action, Language } from "contracts";
const lines = {
  CUSTOMER_NOT_REACHABLE:
    "We couldn’t reach you. Which day and slot work for delivery?|आपसे संपर्क नहीं हो पाया। किस दिन और समय डिलीवरी लेंगे?|Aapse baat nahi ho paayi. Kis din aur slot mein delivery chahiye?|உங்களைத் தொடர்புகொள்ள முடியவில்லை. எந்த நாள், நேரம் வசதி?|Ungalai thodarbu kolla mudiyala. Endha naal, neram vasadhi?",
  FUTURE_DELIVERY_REQUESTED:
    "When else can you receive your delivery?|डिलीवरी के लिए कौन सा दूसरा दिन और समय ठीक रहेगा?|Delivery ke liye doosra din aur slot batayein.|மாற்று நாள் மற்றும் நேரம் சொல்லுங்கள்.|Vera naal, neram sollunga.",
  ADDRESS_ISSUE:
    "We need a corrected address. Send house and street, landmark, city, pincode.|कृपया सही घर और गली, पहचान की जगह, शहर, पिनकोड भेजें।|Sahi ghar aur gali, landmark, shehar, pincode bhejein.|சரியான வீடு மற்றும் தெரு, அடையாளம், நகரம், அஞ்சல் குறியீடு அனுப்பவும்.|Sariyana veedu matrum theru, landmark, oor, pincode anuppunga.",
  CUSTOMER_REFUSED:
    "Would you like to return the order or fix a delivery issue?|ऑर्डर वापस भेजना है या डिलीवरी में मदद चाहिए?|Order wapas bhejna hai ya delivery mein madad chahiye?|திருப்பி அனுப்ப வேண்டுமா அல்லது டெலிவரிக்கு உதவி வேண்டுமா?|Thiruppi anuppanuma illa delivery udhavi venuma?",
  NOT_ORDERED:
    "Would you like a review of this order or to return it?|ऑर्डर की जाँच करवानी है या वापस भेजना है?|Order check karwana hai ya wapas bhejna hai?|ஆர்டரைச் சரிபார்க்க வேண்டுமா அல்லது திருப்பி அனுப்ப வேண்டுமா?|Order check pannanuma illa thiruppi anuppanuma?",
  COD_NOT_READY:
    "Was cash payment a problem? Would you prefer online payment or another delivery time?|नकद देने में दिक्कत थी? ऑनलाइन भुगतान या दूसरा समय चाहेंगे?|Cash ki dikkat thi? Online payment ya doosra slot chahiye?|பணம் கொடுக்க முடியவில்லையா? ஆன்லைன் கட்டணமா, வேறு நேரமா?|Cash prachanaiya? Online payment illa vera nerama?",
  UNKNOWN:
    "How can I help with your missed delivery?|डिलीवरी के लिए क्या मदद चाहिए?|Delivery mein kya madad chahiye?|டெலிவரிக்கு என்ன உதவி வேண்டும்?|Delivery ku enna udhavi venum?",
  slot: "Choose morning, afternoon or evening.|सुबह, दोपहर या शाम चुनें।|Subah, dopahar ya shaam chunein.|காலை, மதியம் அல்லது மாலை தேர்ந்தெடுக்கவும்.|Kaalai, madhiyam illa maalai?",
  date: "Please choose a delivery date from|इनमें से तारीख चुनें|Inmein se date chunein|தேதியைத் தேர்ந்தெடுக்கவும்|Date select pannunga",
  pin: "Please send a serviceable six-digit pincode.|सेवा वाला छह अंकों का पिनकोड भेजें।|Service wala 6 digit pincode bhejein.|சேவை உள்ள ஆறு இலக்க அஞ்சல் குறியீட்டை அனுப்பவும்.|Service irukkura 6 digit pincode anuppunga.",
  landmark:
    "Please send the landmark.|पहचान की जगह बताइए।|Landmark batayein.|அடையாளம் சொல்லுங்கள்.|Landmark sollunga.",
  confirm:
    "Please confirm|कृपया पुष्टि करें|Confirm karein|உறுதிப்படுத்தவும்|Confirm pannunga",
  address:
    "Update address|पता बदलें|Pata badlein|முகவரி மாற்றம்|Mugavari maatram",
  reattempt:
    "Delivery attempt|डिलीवरी का प्रयास|Delivery ki koshish|டெலிவரி முயற்சி|Delivery muyarchi",
  morning: "morning|सुबह|subah|காலை|kaalai",
  afternoon: "afternoon|दोपहर|dopahar|மதியம்|madhiyam",
  evening: "evening|शाम|shaam|மாலை|maalai",
  "payment-mode":
    "Switch to prepaid|प्रीपेड में बदलें|Prepaid karein|முன்பணம் முறைக்கு மாற்றம்|Prepaid ku maathanuma",
  rto: "Return this order to sender|ऑर्डर वापस भेजें|Order wapas bhejein|ஆர்டரைத் திருப்பி அனுப்புதல்|Order thiruppi anuppanuma",
  "opt-out":
    "Automated messages have stopped.|स्वचालित संदेश बंद कर दिए हैं।|Automatic messages band kar diye hain.|தானியங்கி செய்திகள் நிறுத்தப்பட்டன.|Automatic messages niruthiyachu.",
  scheduled:
    "Delivery attempt scheduled for|डिलीवरी का प्रयास तय हुआ|Delivery attempt schedule ho gaya|டெலிவரி முயற்சி திட்டமிடப்பட்டது|Delivery attempt schedule aayiduchu",
  changed:
    "Address updated.|पता बदल दिया गया है।|Pata badal diya hai.|முகவரி மாற்றப்பட்டது.|Mugavari maathiyachu.",
  partial:
    "Address updated. Delivery time is unconfirmed.|पता बदल गया। डिलीवरी का समय पक्का नहीं है।|Pata badal gaya. Delivery slot confirm nahi hua.|முகவரி மாற்றப்பட்டது. நேரம் உறுதியாகவில்லை.|Mugavari maathiyachu. Neram confirm aagala.",
  prepaid:
    "Payment mode changed to prepaid. Payment is unconfirmed.|प्रीपेड मोड चुना गया। भुगतान की पुष्टि नहीं हुई है।|Prepaid mode ho gaya. Payment confirm nahi hai.|முன்பணம் முறைக்கு மாறியது. பணம் செலுத்தியது உறுதியாகவில்லை.|Prepaid mode aayiduchu. Payment confirm aagala.",
  returned:
    "Return to sender recorded.|वापसी दर्ज हो गई है।|Return darj ho gaya hai.|திருப்பி அனுப்பப் பதிவு செய்யப்பட்டது.|Return padhivu aayiduchu.",
  review:
    "This needs a manual review. I can’t confirm a change.|जाँच ज़रूरी है। बदलाव की पुष्टि नहीं कर सकता।|Manual review chahiye. Badlav confirm nahi hai.|சரிபார்ப்பு தேவை. மாற்றத்தை உறுதி செய்ய முடியவில்லை.|Review venum. Maatram confirm aagala.",
  options:
    "Support can help you request another delivery attempt or a return.|सहायता टीम से दोबारा डिलीवरी या वापसी के लिए कह सकते हैं।|Support se dobara delivery ya return ke liye keh sakte hain.|மீண்டும் விநியோகம் செய்யவோ திருப்பி அனுப்பவோ உதவிக் குழுவைக் கேட்கலாம்.|Support kitta delivery marubadi allathu return ketkalaam.",
  support:
    "For help, contact delivery support.|मदद के लिए डिलीवरी सहायता टीम से संपर्क करें।|Madad ke liye delivery support se baat karein.|உதவிக்கு விநியோகக் குழுவைத் தொடர்பு கொள்ளுங்கள்.|Udhavikku delivery support-ai thodarbu kollunga.",
  close:
    "I’ll end this chat here. Thank you.|बातचीत यहीं समाप्त करते हैं। धन्यवाद।|Chat yahin band karte hain. Dhanyavaad.|உரையாடலை முடிக்கிறேன். நன்றி.|Chat mudikkiren. Nandri.",
  redirect:
    "I can only help with this delivery. What would you like to change?|मैं सिर्फ़ इस डिलीवरी में मदद कर सकता हूँ। क्या बदलना है?|Sirf is delivery mein madad kar sakta hoon. Kya badalna hai?|இந்த டெலிவரிக்கு மட்டும் உதவ முடியும். என்ன மாற்ற வேண்டும்?|Indha delivery ku mattum udhavi seiya mudiyum. Enna maathanum?",
};
export type Reply = keyof typeof lines;
export function say(l: Language, k: Reply) {
  return lines[k].split("|")[
    ["en", "hi", "hinglish", "ta", "ta-latin"].indexOf(l)
  ]!;
}
export function opening(l: Language, reason: string) {
  return say(l, Object.hasOwn(lines, reason) ? (reason as Reply) : "UNKNOWN");
}
export function describe(l: Language, actions: Action[], done = false) {
  return actions
    .map((a) => {
      if (a.kind === "reattempt")
        return [
          say(l, done ? "scheduled" : "reattempt"),
          a.body.date,
          say(l, a.body.slot),
        ].join(" ");
      if (a.kind === "address")
        return done
          ? say(l, "changed")
          : [
              say(l, "address"),
              a.body.line1,
              a.body.landmark,
              a.body.city,
              a.body.pincode,
            ].join(", ");
      return say(
        l,
        done && a.kind === "payment-mode"
          ? "prepaid"
          : done && a.kind === "rto"
            ? "returned"
            : a.kind,
      );
    })
    .join(" · ");
}
