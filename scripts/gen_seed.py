"""Builds supabase/seed.sql: sample data that matches the published prototype.
Values come from the prototype (5 Dec 2026) and the list in
FP_prototype_sample_values.md. Edit the data here and re-run; do not hand-edit seed.sql."""
import itertools, pathlib

def q(v):
    if v is None: return 'null'
    if isinstance(v, bool): return 'true' if v else 'false'
    if isinstance(v, (int, float)): return str(v)
    return "'" + str(v).replace("'", "''") + "'"

DEST = ['White & Black Desert', 'Siwa Oasis', 'Safaga, Red Sea', 'Bahariya Oasis', 'Great Sand Sea']

TOURS = [
 dict(code='wb', name='White & Black Desert, 2 nights', short='White & Black Desert', type='Safari', dest='White & Black Desert',
      days=3, price=9500, max=14, min=6, pickup='Hotel pick-up in Cairo, 7:00', ptime='07:00', guide='karim',
      summary='Desert safari from Cairo: Black Desert by 4x4 and two nights camping in the White Desert.',
      know='Long drives on desert tracks. Not suitable during pregnancy or with a serious back condition. Bring warm clothes for the night.',
      it=[('Day 1','7:00, hotel pick-up, Cairo','Your guide meets you in the lobby'),('Day 1','Afternoon, Black Desert','Stops by 4x4 jeep'),('Day 1','Evening, White Desert camp','Dinner, two nights under the stars'),('Day 2','Sunrise at camp','Breakfast as the sun comes up over the chalk formations'),('Day 2','Morning, Crystal Mountain and Agabat valley','Short 4x4 drive to the quartz ridge and the valley of white cliffs'),('Day 2','Afternoon, White Desert walk','Guided walk among the mushroom and chicken rocks, time to rest in the shade'),('Day 2','Evening, second night at camp','Dinner by the fire, stars, early night before the drive back'),('Day 3','Back to Cairo','Drop-off at your hotel by evening')],
      inc=['Hotel pick-up and drop-off','English-speaking guide','Camp, dinner and breakfast','Park entry fees'], exc=['Lunch on day 1','Tips'],
      # (date, booked, guide) booked numbers from the prototype tour pages
      trips=[('2026-12-10',[('hannah',2),(None,3),(None,3),(None,2)],'karim'),('2026-12-13',[(None,3),(None,2)],'karim'),('2026-12-17',[(None,4),(None,4),(None,3),(None,3)],'karim'),('2026-12-20',[(None,2)],'karim')]),
 dict(code='si', name='Siwa Oasis, 4 nights', short='Siwa Oasis', type='Safari', dest='Siwa Oasis',
      days=5, price=15900, max=10, min=4, pickup='Hotel pick-up in Cairo, 6:30', ptime='06:30', guide='omar',
      summary='Desert safari from Cairo: salt lakes, Shali fortress, Cleopatra spring and the Great Sand Sea.',
      know='About 9 hours of driving each way. Not suitable during pregnancy or with a serious back condition. Bring a swimsuit for the springs.',
      it=[('Day 1','6:30, hotel pick-up, Cairo','Long drive west with a lunch stop on the way'),('Day 1','Evening, arrive in Siwa','Eco-lodge by the salt lakes'),('Days 2 to 4','Oasis days','Salt lakes, Shali fortress, Cleopatra spring and the Great Sand Sea by 4x4'),('Day 5','Back to Cairo','Drop-off at your hotel by evening')],
      inc=['Hotel pick-up and drop-off','English-speaking guide','Eco-lodge, breakfast and dinner','Great Sand Sea by 4x4'], exc=['Lunches','Tips'],
      trips=[('2026-12-13',[(None,2),(None,2),(None,2)],None),('2026-12-20',[(None,2),(None,2)],'omar'),('2027-01-07',[(None,4),(None,3),(None,3)],'omar'),('2027-01-10',[],'omar')]),
 dict(code='he', name='Black sand therapy, Safaga, 14 days', short='Safaga black sand therapy', type='Health', dest='Safaga, Red Sea',
      days=14, price=42000, max=8, min=3, pickup='Airport pick-up, Hurghada, 7:00', ptime='07:00', guide='mona',
      summary='Health trip in Safaga: doctor check-in, then daily black sand and sea sessions.',
      know='A doctor reviews your health form before any session.',
      it=[('Day 1','Airport pick-up, Hurghada','Transfer to your hotel in Safaga, about 1 hour'),('Day 2','Doctor check-in','A doctor reviews your health form before any session'),('Days 2 to 13','Daily sessions','Morning sand and sea sessions, rest in the afternoon'),('Day 14','Airport drop-off','Back to Hurghada airport')],
      inc=[], exc=[],
      trips=[('2026-12-14',[('klaus',1),(None,2)],'mona'),('2026-12-28',[(None,2)],'mona'),('2027-01-11',[(None,3),(None,3),(None,2)],'mona'),('2027-01-25',[],'mona')]),
]

STAFF = [
 ('hassan','Hassan Omar','hassan.omar@auctours.example','Managing Director',False,'Arabic, English'),
 ('lina','Lina Emad','lina.emad@auctours.example','Customer Care',False,'Arabic, English'),
 ('karim','Karim Mansour','karim.mansour@auctours.example','Guide',False,'Arabic, English, French'),
 ('omar','Omar Saeed','omar.saeed@auctours.example','Guide',False,'Arabic, English, Italian'),
 ('mona','Mona Adel','mona.adel@auctours.example','Guide',False,'Arabic, English, German'),
]
GUIDE_DEST = {'karim':['White & Black Desert','Bahariya Oasis'],'omar':['Siwa Oasis','Great Sand Sea'],'mona':['Safaga, Red Sea']}

SUPPLIERS = [('Bahariya 4x4 partner','Transport','White & Black Desert'),('White Desert camp partner','Accommodation','White & Black Desert'),
 ('Camp kitchen','Meals','White & Black Desert'),('Siwa road transfer partner','Transport','Siwa Oasis'),
 ('Hurghada airport transfers','Transport','Safaga, Red Sea'),('Safaga beach hotel','Accommodation','Safaga, Red Sea')]
# (tour code, start date, supplier, item type, reference, cost) from the prototype preparation checklist
PREP = [('wb','2026-12-10','Bahariya 4x4 partner','Transport','TR-1022',6000),('wb','2026-12-10','White Desert camp partner','Accommodation','AC-310',8400),
 ('wb','2026-12-10','Camp kitchen','Meals','ME-310',3000),('si','2026-12-13','Siwa road transfer partner','Transport','TR-1031',9000),
 ('he','2026-12-14','Hurghada airport transfers','Transport','TR-1040',1800),('he','2026-12-14','Safaga beach hotel','Accommodation','AC-882',58000)]

TOURISTS = {'hannah':('Hannah Clarke','hannah.clarke@example.com','+44 7700 900123','United Kingdom','Manchester','AT-4182'),
            'klaus':('Klaus Becker','klaus.becker@example.com','+49 151 2345 6789','Germany','Hamburg','AT-4120')}
# Invented names for the other sample bookings (sample data, not real people).
FILL = ['Marco Rossi','Julie Dubois','Sora Tanaka','Ana Lopez','Tom Becker','Leila Haddad','Pieter de Vries','Emma Walsh','Yusuf Kaya',
        'Ines Moreau','Daniel Novak','Sara Lindqvist','Ahmed Farouk','Chloe Martin','Lukas Weber','Nadia Hassan','Oliver Grant','Mia Russo',
        'Karl Jensen','Aya Mostafa','Paolo Conti','Hana Sato','Ben Carter','Lea Fischer','Omar Khalil','Grace Kim','Felix Braun','Rania Adel']

SETTINGS = [('Booking Rules','hold_minutes',15,'min','How long seats are held while a guest pays'),
 ('Booking Rules','minimum_check_days',7,'days','Days before departure when the minimum is checked'),
 ('Cancellation Rules','full_refund_days',7,'days','Full refund when cancelled at least this many days before'),
 ('Cancellation Rules','partial_refund_percent',50,'%','Refund share after the full-refund deadline, until the no-refund cut-off'),
 ('Cancellation Rules','partial_refund_hours',48,'h','Partial refund until this many hours before pick-up, then none'),
 ('Response Targets','reply_minutes',15,'min','First reply to a guest message'),
 ('Response Targets','escalate_minutes',15,'min','Escalate when a request has no reply after this'),
 ('Response Targets','health_reply_hours',24,'h','Reply to a health question'),
 ('Response Targets','review_reply_hours',48,'h','Reply to a public review'),
 ('Service Rules','low_score',2,'of 5','A score at or below this opens a recovery case'),
 ('Service Rules','auto_close_days',7,'days','Close a request this many days after our last reply when the guest does not answer'),
 ('Targets','target_reply_minutes',15,'min','Weekly target: reply time'),
 ('Targets','target_online_percent',70,'%','Weekly target: share of guest contacts that need no phone call'),
 ('Targets','target_fill_percent',90,'%','Weekly target: seats filled'),
 ('Targets','target_score',4.5,'of 5','Weekly target: average trip score'),
 ('Targets','target_reviews_percent',100,'%','Weekly target: reviews answered in time')]

TEMPLATES = [('conf','Booking confirmation','Guest',"Hi {name}, your booking for {tour} on {date} is confirmed. Your reference is {ref}. Your guide's name and pick-up details arrive the day before.",['name','tour','date','ref']),
 ('pre','Pre-trip details','Guest','Hi {name}, {tour} starts on {date}. Pick-up: {pickup}. Your guide is {guide}. See what to bring in My trip.',['name','tour','date','pickup','guide']),
 ('canc','Trip cancelled by AUC Tours','Guest','Hi {name}, we have had to cancel {tour} on {date} because {reason}. Choose a new date or a full refund in My trip by {deadline}.',['name','tour','date','reason','deadline']),
 ('itin','Itinerary updated','Guest','Hi {name}, we updated the plan for {tour} on {date}. See the latest itinerary in My trip.',['name','tour','date']),
 ('qdelay','Reply: apology for a delay','Staff reply','Hi {name}, sorry for the wait. [What happened]. We will update you by [time].',['name']),
 ('qpick','Reply: new pick-up time','Staff reply','Hi {name}, your new pick-up time is [time] at [place]. [Guide] will meet you there.',['name']),
 ('qopt','Reply: refund or new date','Staff reply','Hi {name}, we are sorry. You can move to another date with seats, or get a full refund to your card. Which would you prefer?',['name']),
 ('trefund','Trip cancelled: refund made','Guest','Hi {name}, we have refunded {refund} for {tour} on {date} to your card. We are sorry about the change and hope to welcome you another time.',['name','refund','tour','date'])]

out = ['-- Generated by scripts/gen_seed.py. Sample data matching the prototype (5 Dec 2026).', 'begin;']
A = out.append
for d in DEST: A(f'insert into destination(name) values ({q(d)});')
for k,n,e,r,h,l in STAFF:
    A(f'insert into staff(full_name,email,role,health_access,languages) values ({q(n)},{q(e)},{q(r)},{q(h)},{q(l)});')
S = lambda k: f"(select id from staff where email={q([s for s in STAFF if s[0]==k][0][2])})"
D = lambda n: f"(select id from destination where name={q(n)})"
for g,ds in GUIDE_DEST.items():
    for d in ds: A(f'insert into guide_destination values ({S(g)},{D(d)});')
for n,t,d in SUPPLIERS: A(f'insert into supplier(name,supplier_type,destination_id) values ({q(n)},{q(t)},{D(d)});')
# Invented first names for the other travellers in a sample booking (surname follows the lead's)
COMPANION_NAMES = ['James','Sophie','Liam','Clara','Noah','Elena','Adam','Laura','Oscar','Nina','Felix','Rana','Hugo','Lea','Samir','Alice','Theo','Maya','Jonas','Eva','Kai','Ella','Max','Salma','Luca','Anna','Youssef','Ida','Victor','Lotte','Tarek','Greta','Rami','Zoe','Henry','Iris','Malek','Nora','Amir','Julia']
import itertools as _it
companion = _it.cycle(COMPANION_NAMES)
for t in TOURS:
    A(f"insert into tour(code,name,short_name,tour_type,destination_id,summary,itinerary,duration_days,price_per_person,max_capacity,min_travellers,pickup_note,pickup_time,good_to_know,published_at) values ({q(t['code'])},{q(t['name'])},{q(t['short'])},{q(t['type'])},{D(t['dest'])},{q(t['summary'])},{q('; '.join(x[1] for x in t['it']))},{t['days']},{t['price']},{t['max']},{t['min']},{q(t['pickup'])},{q(t['ptime'])},{q(t['know'])},'2026-11-20');")
    T = f"(select id from tour where code={q(t['code'])})"
    for i,(dl,ti,de) in enumerate(t['it'],1): A(f'insert into tour_itinerary_day(tour_id,sort_order,day_label,title,detail) values ({T},{i},{q(dl)},{q(ti)},{q(de)});')
    for inc,lst in ((True,t['inc']),(False,t['exc'])):
        for i,x in enumerate(lst,1): A(f'insert into tour_inclusion(tour_id,included,sort_order,item) values ({T},{q(inc)},{i},{q(x)});')
for k,(n,e,p,c,city,ref) in TOURISTS.items():
    A(f'insert into tourist(full_name,email,phone,country,home_city) values ({q(n)},{q(e)},{q(p)},{q(c)},{q(city)});')
fill = iter(FILL); refn = itertools.count(4130)
for t in TOURS:
    for date,books,g in t['trips']:
        booked = sum(b[1] for b in books)
        status = 'Confirmed' if booked >= t['min'] else 'Open'
        A(f"insert into trip(tour_id,guide_id,start_date,end_date,capacity,status) values ((select id from tour where code={q(t['code'])}),{S(g) if g else 'null'},{q(date)},date {q(date)} + {t['days']-1},{t['max']},{q(status)});")
        TR = f"(select tr.id from trip tr join tour x on x.id=tr.tour_id where x.code={q(t['code'])} and tr.start_date={q(date)})"
        for who,n in books:
            if who: name,email,_,_,_,ref = TOURISTS[who]
            else:
                name = next(fill); email = name.lower().replace(' ','.') + '@example.com'; ref = f'AT-{next(refn)}'
                A(f'insert into tourist(full_name,email) values ({q(name)},{q(email)}) on conflict (email) do nothing;')
            A(f"insert into booking(reference,tourist_id,trip_id,num_travellers,total_amount,status,payment_status,payment_reference) values ({q(ref)},(select id from tourist where email={q(email)}),{TR},{n},{n*t['price']},'Confirmed','Paid',{q('PAY-'+ref[3:])});")
            B = f"(select id from booking where reference={q(ref)})"
            A(f'insert into booking_traveller(booking_id,full_name,is_lead) values ({B},{q(name)},true);')
            for j in range(2,n+1): A(f"insert into booking_traveller(booking_id,full_name) values ({B},{q(next(companion)+' '+name.split()[-1])});")
# Past trips (sample, chosen 5 Dec): one White & Black and one Safaga trip already completed, with scores and public reviews.
PAST = [('wb','2026-11-26','karim',[('Marco Rossi','AT-4101',2),('Sora Tanaka','AT-4102',1),('Ana Lopez','AT-4104',1)]),('he','2026-11-09','mona',[('Julie Dubois','AT-4103',1)])]
for code,date,g,books in PAST:
    t = next(x for x in TOURS if x['code']==code)
    A(f"insert into trip(tour_id,guide_id,start_date,end_date,capacity,status) values ((select id from tour where code={q(code)}),{S(g)},{q(date)},date {q(date)} + {t['days']-1},{t['max']},'Completed');")
    TR = f"(select tr.id from trip tr join tour x on x.id=tr.tour_id where x.code={q(code)} and tr.start_date={q(date)})"
    for name,ref,n in books:
        email = name.lower().replace(' ','.') + '@example.com'
        A(f'insert into tourist(full_name,email) values ({q(name)},{q(email)}) on conflict (email) do nothing;')
        A(f"insert into booking(reference,tourist_id,trip_id,num_travellers,total_amount,status,payment_status,payment_reference,created_at) values ({q(ref)},(select id from tourist where email={q(email)}),{TR},{n},{n*t['price']},'Confirmed','Paid',{q('PAY-'+ref[3:])},date {q(date)} - 20);")
        B = f"(select id from booking where reference={q(ref)})"
        A(f'insert into booking_traveller(booking_id,full_name,is_lead) values ({B},{q(name)},true);')
        for j in range(2,n+1): A(f"insert into booking_traveller(booking_id,full_name) values ({B},{q(next(companion)+' '+name.split()[-1])});")
# Scores and public reviews (ages from the prototype Reviews screen: Marco 26 h, Sora 30 h answered in time, Julie 40 h).
FEEDBACK = [('AT-4101',5,'Everything was on time and the camp dinner under the stars was the highlight.',26,'Karim knew every rock and star. The camp dinner was the best meal of our holiday.',None),
 ('AT-4102',4,'Lovely trip, long drive.',30,'Beautiful desert and a kind guide. The drive back felt long, bring a pillow.','Thank you, Sora. We are adding a stop on the way back so the drive is easier.'),
 ('AT-4103',2,'The hotel was nothing like the photos.',40,'The sessions were well run but the hotel was tired and the photos online are misleading.',None)]
for ref,score,comm,hours,text,reply in FEEDBACK:
    B = f"(select id from booking where reference={q(ref)})"
    A(f"insert into feedback(booking_id,score,comments,review_invite_sent,created_at) values ({B},{score},{q(comm)},true,now()-interval '{hours+1} hours');")
    A(f"insert into public_review(feedback_id,tour_id,author_name,platform,rating,review_text,posted_at{',replied_by,reply_text,replied_at' if reply else ''}) select f.id,t.tour_id,x.full_name,'AUC Tours site',{score},{q(text)},now()-interval '{hours} hours'{(',' + S('hassan') + ',' + q(reply) + ',now()-interval ' + repr(str(hours-20)+' hours')) if reply else ''} from feedback f join booking b on b.id=f.booking_id join trip t on t.id=b.trip_id join tourist x on x.id=b.tourist_id where b.reference={q(ref)};")
for code,date,sup,typ,ref,cost in PREP:
    A(f"insert into trip_preparation(trip_id,supplier_id,item_type,booking_reference,cost,status) values ((select tr.id from trip tr join tour x on x.id=tr.tour_id where x.code={q(code)} and tr.start_date={q(date)}),(select id from supplier where name={q(sup)}),{q(typ)},{q(ref)},{cost},'Booked');")
for c,n,v,u,dsc in SETTINGS: A(f'insert into setting(category,name,value,unit,description) values ({q(c)},{q(n)},{v},{q(u)},{q(dsc)});')
for c,n,a,b,req in TEMPLATES: A(f"insert into message_template(code,name,audience,body,required_fields) values ({q(c)},{q(n)},{q(a)},{q(b)},array[{','.join(q(x) for x in req)}]::text[]) on conflict (code) do nothing;")
# Two approvals waiting for the managing director (prototype Approvals screen).
A(f"insert into request(tourist_id,contact_name,contact_email,type,channel,priority,status,subject,assigned_staff_id,approval_status,approval_amount,created_at,first_response_at) values ((select id from tourist where email='julie.dubois@example.com'),'Julie Dubois','julie.dubois@example.com','Exception','App','High','Escalated','Partial refund after a poor trip',{S('lina')},'Waiting',2400,now()-interval '1 day',now()-interval '1 day'+interval '12 minutes');")
A("insert into request_update(request_id,from_guest,body,created_at) select id,true,'The trip was fine but the hotel in Safaga was nothing like the photos. I would like part of my money back.',created_at from request where subject='Partial refund after a poor trip';")
A(f"insert into request_update(request_id,staff_id,from_guest,body,created_at) select id,{S('lina')},false,'I am sorry to hear that, Julie. I have asked our managing director to approve a partial refund and will come back to you as soon as it is decided.',created_at+interval '12 minutes' from request where subject='Partial refund after a poor trip';")
A(f"insert into request(tourist_id,contact_name,contact_email,booking_id,type,channel,priority,status,subject,assigned_staff_id,approval_status,created_at,first_response_at) values ((select id from tourist where email='klaus.becker@example.com'),'Klaus Becker','klaus.becker@example.com',(select id from booking where reference='AT-4120'),'Recovery','App','High','Escalated','Free airport transfer as a remedy',{S('lina')},'Waiting',now()-interval '2 days',now()-interval '2 days');")
A(f"insert into request_update(request_id,staff_id,from_guest,internal,body,created_at) select id,{S('lina')},false,true,'Klaus scored the trip 2 of 5 because the pick-up was 40 minutes late. Proposing a free airport transfer on his next trip.',created_at from request where subject='Free airport transfer as a remedy';")
A("-- Confirmation messages for the sample bookings (needs the guest_messages migration).")
A("update request set feedback_id=(select f.id from feedback f join booking b on b.id=f.booking_id where b.reference='AT-4103'), booking_id=(select id from booking where reference='AT-4103') where subject='Partial refund after a poor trip';")
A("select add_guest_message(id, 'conf') from booking where status = 'Confirmed';")
A("select prep_defaults(id) from trip where start_date >= current_date and status in ('Open','Confirmed');")
A('commit;')
pathlib.Path(__file__).resolve().parent.parent.joinpath('supabase','seed.sql').write_text('\n'.join(out)+'\n')
print(len(out),'lines')
