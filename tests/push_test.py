# decrypts what lib/push.php makes, as a browser would
import base64, subprocess, json, sys, http_ece
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import serialization
k = ec.generate_private_key(ec.SECP256R1())
pub = k.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
import os; auth = os.urandom(16)
b = lambda x: base64.urlsafe_b64encode(x).decode().rstrip('=')
php = "require 'lib/push.php'; echo base64_encode(push_encrypt('{\"t\":\"Ravi absent\"}', '%s', '%s'));" % (b(pub), b(auth))
ct = base64.b64decode(subprocess.check_output(['php', '-r', php]))
pt = http_ece.decrypt(ct, private_key=k, auth_secret=auth, version='aes128gcm')
print('decrypted:', pt)
assert json.loads(pt)['t'] == 'Ravi absent'
# VAPID signature check
php2 = "require 'lib/push.php'; $v=vapid_make_keys(); $h=b64u('{\"a\":1}'); openssl_sign($h, $s, openssl_pkey_get_private($v['private_pem']), OPENSSL_ALGO_SHA256); echo json_encode(['pub'=>$v['public'],'h'=>$h,'sig'=>b64u(der_to_raw($s))]);"
o = json.loads(subprocess.check_output(['php', '-r', php2]))
d = lambda s: base64.urlsafe_b64decode(s + '=' * (-len(s) % 4))
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives import hashes
raw = d(o['sig']); sig = encode_dss_signature(int.from_bytes(raw[:32],'big'), int.from_bytes(raw[32:],'big'))
pk = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), d(o['pub']))
pk.verify(sig, o['h'].encode(), ec.ECDSA(hashes.SHA256())); print('vapid signature ok')
